import { type Api } from 'src/command-center/contract';
import { CALL, DEAL, DECISION_MARK, LISTING, LISTING_QUESTION, PERSON, PERSON_B68 } from 'src/ids';
import { type FollowUp } from 'src/jobs/nurture';
import { readNurture } from 'src/jobs/nurture-run';
import { STANDARD } from 'src/make-it-ours/state';
import { type ViewerAccess } from 'src/roles/viewer';

export type MonthlyRow = FollowUp & { name: string; key: string; until: string | null };
export type Monthly = { english: boolean; rows: MonthlyRow[] | null; canAct: boolean };

const person = STANDARD.person.object;
const fields = [STANDARD.person.fields.name, PERSON.buyerStage, PERSON.sellerStage, PERSON.brokerStatus, PERSON.lostReason, ...Object.values(PERSON_B68)];
const mayRead = (viewer: ViewerAccess) =>
  [CALL, LISTING, LISTING_QUESTION, DEAL, DECISION_MARK].every(({ object }) => viewer.canRead(object))
  && fields.every((field) => viewer.canReadField(person, field))
  && viewer.canReadField(LISTING.object, LISTING.field.owner);

const keyOf = (id: string) => 'crm.nurture.' + id;
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);

export const afterNurtureCall = async (api: Api, viewer: ViewerAccess, id: string, now: Date) => {
  if (!mayRead(viewer) || !Object.values(PERSON_B68).every((field) => viewer.canUpdateField(person, field))) return;
  try {
    const { changes } = await readNurture(api, now, id);
    if (changes.length) await api.updateByValue('Person', 'People', changes, (value) => value);
  } catch {
    console.warn('Call saved. The daily nurture job will refresh the People view.');
  }
};

export const monthlyRows = async (api: Api, viewer: ViewerAccess, now: Date, id?: unknown): Promise<Monthly> => {
  const user = await api.metadata<{ currentUser: { workspaceMember: { locale: string | null } | null } }>('{ currentUser { workspaceMember { locale } } }');
  const english = user.currentUser.workspaceMember?.locale?.startsWith('en') ?? false;
  if (!mayRead(viewer) || (id !== undefined && !validId(id))) return { english, rows: null, canAct: false };
  const { followUps } = await readNurture(api, now, id);
  const marks = await api.readWhereIn<{ name: string; action: string; version: string | null; until: string | null }>('decisionMarks', 'name action version until', 'name', followUps.map((row) => keyOf(row.id)));
  const byKey = new Map(marks.map((mark) => [mark.name, mark]));
  const rows = followUps.map((row) => {
    const key = keyOf(row.id);
    const mark = byKey.get(key);
    const until = mark?.version === row.version && mark.action === 'SNOOZED' && mark.until && Date.parse(mark.until) > now.getTime() ? mark.until : null;
    return { ...row, key, until };
  });
  rows.sort((a, b) => Number(!!a.until) - Number(!!b.until) || a.dueAt.localeCompare(b.dueAt));
  return { english, rows, canAct: viewer.canUpdate(DECISION_MARK.object) && viewer.canUpdate(person) };
};

export const currentDue = async (api: Api, viewer: ViewerAccess, now: Date, id: unknown, version: unknown) => {
  if (!validId(id) || typeof version !== 'string') return null;
  const { rows, canAct, english } = await monthlyRows(api, viewer, now, id);
  const row = rows?.[0];
  return canAct && row?.due && !row.until && row.version === version ? { row, english } : null;
};

type Permission = (api: Api, personId: string, purpose: 'HOME_VALUE') => Promise<boolean>;

export const monthlyDraft = async (api: Api, viewer: ViewerAccess, now: Date, id: unknown, version: unknown,
  checkContactPermission: Permission = async () => false) => {
  const current = await currentDue(api, viewer, now, id, version);
  if (!current) return { status: 'stale' } as const;
  const { row, english } = current;
  const allowed = await checkContactPermission(api, row.id, 'HOME_VALUE').catch(() => false);
  if (allowed !== true) return { status: 'blocked' } as const;
  const greeting = row.name ? ' ' + row.name : '';
  const text = english
    ? `Hello${greeting}, would you like an update on home values in your area?`
    : `أهلًا${greeting}، تحب تعرف آخر أسعار العقارات في منطقتك؟`;
  return { status: 'private', text } as const;
};
