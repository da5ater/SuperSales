import { validate as isUuid } from 'uuid';

import { type Api } from 'src/command-center/contract';
import { LISTING, MARKETING_CAMPAIGN, MEDIA } from 'src/ids';
import { guardOn } from 'src/jobs/api';
import { type Campaign, type CampaignReply, type CampaignRequest, STAGES } from 'src/marketing/contract';
import { readCoverUrls } from 'src/pulse/io';
import { mayRead, type ViewerAccess } from 'src/roles/viewer';

// The SDK stubs default field IDs with proxies in logic bundles. Use the manifest ID for permission checks.
export const CAMPAIGN_UPDATED_AT = '743a8e26-e41d-5632-9b5a-1bad4bcb052e';
const { object, field } = MARKETING_CAMPAIGN;
const fields = [field.listing, field.assigneeId, field.dueDate, field.blocker, field.stage, field.revision];
export const mayPlan = (viewer: ViewerAccess) =>
  mayRead(viewer, [object, LISTING.object, MEDIA.object], [
    ...fields.map((field) => ({ object, field })),
    { object, field: CAMPAIGN_UPDATED_AT },
    { object: LISTING.object, field: LISTING.field.status },
    { object: LISTING.object, field: LISTING.field.property },
    { object: MEDIA.object, field: MEDIA.field.thumbnail },
  ]) && fields.every((field) => viewer.canUpdateField(object, field));

type Change = Exclude<CampaignRequest, { action: 'list' }>;
const isDay = (day: string) => {
  if (typeof day !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day);
};

const valid = (request: Change) =>
  isUuid(request.id) && isUuid(request.listingId) && isUuid(request.assigneeId) &&
  isDay(request.dueDate) &&
  typeof request.blocker === 'string' && request.blocker.length <= 500 &&
  (request.action === 'create' || (
    request.action === 'update' && STAGES.includes(request.stage) &&
    Number.isSafeInteger(request.revision) && request.revision > 0 &&
    typeof request.updatedAt === 'string' && new Date(request.updatedAt).toJSON() === request.updatedAt
  ));

type Listing = { id: string; name: string | null; propertyId: string | null };
type Member = { id: string; name: { firstName: string | null; lastName: string | null } | null };
type Stored = Omit<Campaign, 'name' | 'assigneeId' | 'dueDate' | 'blocker'> & {
  name: string | null;
  assigneeId: string | null;
  dueDate: string | null;
  blocker: string | null;
};
const selection = 'id name listingId assigneeId dueDate blocker stage revision updatedAt';

const save = async (api: Api, change: Change, listings: Map<string, Listing>) => {
  const { id, assigneeId, dueDate, blocker } = change;
  const assignment = { assigneeId, dueDate, blocker: blocker.trim() || null };
  const read = async () => (await api.readAll<Stored>('marketingCampaigns', selection, `{ id: { eq: "${id}" } }`))[0];
  const current = await read();
  if (change.action === 'create') {
    const listing = listings.get(change.listingId);
    if (!listing) return 'unavailable';
    const replay = (saved: Stored) => {
      if (saved.listingId !== listing.id) return 'conflict';
      if (saved.revision === 1 && (saved.assigneeId !== assigneeId || saved.dueDate !== dueDate || (saved.blocker || null) !== assignment.blocker)) return 'conflict';
    };
    if (current) return replay(current);
    const row = { id, name: listing.name, listingId: listing.id, ...assignment, stage: 'PLAN', revision: 1 };
    try {
      if (await api.createMany('MarketingCampaign', 'MarketingCampaigns', [row]) === 1) return;
    } catch {
      // The create may have committed before its reply was lost. Read the same intent below.
    }
    const saved = await read();
    return saved ? replay(saved) : 'failed';
  }

  if (!current || !listings.has(current.listingId)) return 'unavailable';
  const { revision, listingId, updatedAt } = change;
  if (current.revision !== revision || current.listingId !== listingId) return 'conflict';

  const value = { ...assignment, stage: change.stage, revision: revision + 1 };
  const guard = `revision: { eq: ${revision} } listingId: { eq: "${listingId}" } ${guardOn(updatedAt)}`;
  const written = await api.updateByValue('MarketingCampaign', 'MarketingCampaigns', [{ id, value }], (data) => data, guard);
  if (!written) return 'conflict';
};

export const campaigns = async (api: Api, viewer: ViewerAccess, request: CampaignRequest | null | undefined): Promise<CampaignReply> => {
  if (!mayPlan(viewer)) return { ok: false, reason: 'forbidden' };
  if (!request || (request.action !== 'list' && !valid(request))) return { ok: false, reason: 'invalid' };

  try {
    const [available, people] = await Promise.all([
      api.readAll<Listing>('listings', 'id name propertyId', '{ status: { eq: AVAILABLE } }'),
      api.readAll<Member>('workspaceMembers', 'id name { firstName lastName }'),
    ]);
    const listings = new Map(available.map((listing) => [listing.id, listing]));
    const english = viewer.locale?.startsWith('en');
    const untitled = english ? 'Untitled listing' : 'عرض بدون اسم';
    const members = people.map(({ id, name }, index) => ({
      id,
      name: [name?.firstName, name?.lastName].filter(Boolean).join(' ').trim() || `${english ? 'Team member' : 'عضو الفريق'} ${index + 1}`,
    }));

    if (request.action !== 'list') {
      if (!members.some(({ id }) => id === request.assigneeId)) return { ok: false, reason: 'invalid' };
      const reason = await save(api, request, listings);
      if (reason) return { ok: false, reason };
    }

    const ids = [...listings.keys()];
    const [rows, covers] = await Promise.all([
      api.readWhereIn<Stored>('marketingCampaigns', selection, 'listingId', ids),
      readCoverUrls(api, ids),
    ]);
    return {
      ok: true,
      board: {
        campaigns: rows.map((row) => ({
          ...row,
          name: row.name || listings.get(row.listingId)?.name || untitled,
          blocker: row.blocker ?? '',
          assigneeId: row.assigneeId ?? '',
          dueDate: row.dueDate ?? '',
        })),
        listings: available.map(({ id, name, propertyId }) => ({ id, name: name || untitled, propertyId, thumbnail: covers.get(id) ?? null })),
        members,
        today: new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()),
      },
    };
  } catch {
    return { ok: false, reason: 'failed' };
  }
};
