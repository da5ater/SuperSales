import { crm } from 'src/command-center/modules/crm.module';
import { GROUP_POST, JOB_RUN, OFFICE, PERSON, SIGHTING } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { countsAsPost, type SightingSource } from 'src/jobs/broker';
import { countsDirectly, officeWindowStart } from 'src/jobs/office';
import { STANDARD } from 'src/make-it-ours/state';
import { type ViewerAccess } from 'src/roles/viewer';
import { cardState, type RunRow } from 'src/running/now';
import { jobRunId } from 'src/running/track';

type Contact = { id: string; name: string };
type Roles = { brokerStatus: string | null; brokerLikelihood: string | null };
type Item = {
  kind: 'linked' | 'direct';
  id: string;
  date: string;
  source: SightingSource;
  author: Contact | null;
  enteredBy: string | null;
};

export type OfficeEvidence = {
  state: 'pending' | 'running' | 'failed' | 'stale' | 'checked' | 'restricted';
  runId: string | null;
  checkedAt: string | null;
  canRetry: boolean;
  count: number | null;
  relationship: string | null;
  people: (Contact & Roles)[];
  items: Item[];
};

export type OfficeEvidenceReply = { status: 'ok'; office: OfficeEvidence } | { status: 'forbidden' | 'missing' | 'conflict' | 'error' };
export type OfficeRequest = { officeId?: string; retry?: boolean; runId?: string | null };

type Api = Pick<ReturnType<typeof createApi>, 'readWhereIn'>;
type Company = { relationship: string | null; listingsSeen: number | null };
type Person = Roles & { id: string; name: { firstName: string | null; lastName: string | null } | null };
type RecordSource = { id: string; createdBy: { name: string | null } | null };
type Observation = RecordSource & { source: SightingSource; seenAt: string; posterId: string };
type GroupPost = RecordSource & { postedAt: string | null };
type LastRun = Pick<RunRow, 'status' | 'runId' | 'heartbeatAt' | 'finishedAt' | 'lastSuccessAt'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const runKey = jobRunId(`${crm.id}.officeNightly`, null);
const { person, company } = STANDARD;

const readRun = async (api: Api) =>
  (await api.readWhereIn<LastRun>('jobRuns', 'status runId heartbeatAt finishedAt lastSuccessAt', 'id', [runKey]))[0];

const isRunning = (run: LastRun | undefined, now: number) =>
  run?.status === 'RUNNING' &&
  cardState({ ...run, heartbeatSeconds: crm.jobs.officeNightly.heartbeatSeconds, stopRequestedAt: null }, now) !== 'dead';

const stateOf = (run: LastRun | undefined, count: number | null, items: Item[], now: number): OfficeEvidence['state'] => {
  if (!run) return 'pending';
  if (run.status === 'RUNNING') return isRunning(run, now) ? 'running' : 'stale';
  if (run.status !== 'DONE') return 'failed';
  const age = run.finishedAt ? now - Date.parse(run.finishedAt) : Infinity;
  return age <= crm.health.jobs.officeNightly.quietMinutes * 60_000 && count === (items.length || null) ? 'checked' : 'stale';
};

const readItems = async (api: Api, id: string, people: Contact[], now: Date) => {
  const from = officeWindowStart(now);
  const since = `{ gte: "${new Date(from).toISOString()}" }`;
  const authors = new Map(people.map(({ id, name }) => [id, { id, name }]));
  const [linked, direct] = await Promise.all([
    api.readWhereIn<Observation>('sightings', 'id source posterId seenAt createdBy { name }', 'posterId', [...authors.keys()], `seenAt: ${since}`),
    api.readWhereIn<GroupPost>('groupPosts', 'id postedAt createdBy { name }', 'officeId', [id], `postedAt: ${since}`),
  ]);
  const items: Item[] = [];
  for (const row of linked) {
    if (!countsAsPost(row, from)) continue;
    items.push({
      kind: 'linked', id: row.id, date: row.seenAt, source: row.source,
      author: authors.get(row.posterId) ?? null, enteredBy: row.createdBy?.name?.trim() || null,
    });
  }
  for (const row of direct) {
    if (!countsDirectly(row.postedAt, from)) continue;
    items.push({
      kind: 'direct', id: row.id, date: row.postedAt, source: 'FACEBOOK_GROUP',
      author: null, enteredBy: row.createdBy?.name?.trim() || null,
    });
  }
  return items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id));
};

export const officeEvidence = async (
  api: Api, viewer: ViewerAccess, request: OfficeRequest, recount: () => Promise<unknown>, now = new Date(),
): Promise<OfficeEvidenceReply> => {
  const { officeId, retry, runId } = request;
  if (typeof officeId !== 'string' || !UUID.test(officeId)) return { status: 'missing' };
  const readable = (object: string, ...fields: string[]) =>
    viewer.canRead(object) && fields.every((field) => viewer.canReadField(object, field));
  if (!readable(company.object, OFFICE.relationship, OFFICE.listingsSeen)) return { status: 'forbidden' };

  const readCompany = async () =>
    (await api.readWhereIn<Company>('companies', 'relationship listingsSeen', 'id', [officeId]))[0];
  let office = await readCompany();
  if (!office) return { status: 'missing' };

  const canReadPeople = readable(person.object, person.fields.company, person.fields.name, PERSON.brokerStatus, PERSON.brokerLikelihood);
  const canReadEvidence = canReadPeople &&
    readable(SIGHTING.object, SIGHTING.field.poster, SIGHTING.field.source, SIGHTING.field.seenAt, SIGHTING.field.createdBy) &&
    readable(GROUP_POST.object, GROUP_POST.field.office, GROUP_POST.field.postedAt, GROUP_POST.field.createdBy) &&
    readable(JOB_RUN.object, JOB_RUN.field.status, JOB_RUN.field.runId, JOB_RUN.field.heartbeatAt, JOB_RUN.field.finishedAt, JOB_RUN.field.lastSuccessAt);
  const mayRetry = canReadEvidence && viewer.canUpdateField(company.object, OFFICE.listingsSeen) && viewer.canUpdate(JOB_RUN.object);
  let run = canReadEvidence ? await readRun(api) : undefined;
  if (retry === true) {
    if (!mayRetry) return { status: 'forbidden' };
    if (runId !== (run?.runId ?? null) || isRunning(run, now.getTime())) return { status: 'conflict' };
    await recount();
    [office, run] = await Promise.all([readCompany(), readRun(api)]);
    if (!office) return { status: 'missing' };
    if (!run?.runId || run.runId === runId) return { status: 'error' };
  }

  const rows = canReadPeople ? await api.readWhereIn<Person>('people',
    'id name { firstName lastName } brokerStatus brokerLikelihood', 'companyId', [officeId]) : [];
  const people = rows.map(({ id, name, brokerStatus, brokerLikelihood }) => ({
    id, name: [name?.firstName, name?.lastName].join(' ').trim(), brokerStatus, brokerLikelihood,
  }));
  const items = canReadEvidence ? await readItems(api, officeId, people, now) : [];
  const state = canReadEvidence ? stateOf(run, office.listingsSeen, items, now.getTime()) : 'restricted';
  return { status: 'ok', office: {
    state, count: office.listingsSeen, relationship: office.relationship, people, items,
    runId: run?.runId ?? null, checkedAt: run?.lastSuccessAt ?? (run?.status === 'DONE' ? run.finishedAt : null),
    canRetry: mayRetry && state !== 'running',
  } };
};
