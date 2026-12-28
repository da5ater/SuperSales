import { type Api } from 'src/command-center/contract';
import { uid } from 'src/ids';
import { WITH_DELETED } from 'src/jobs/api';
import { type Card, type ListingRow, NEW_WINDOW_MS, selectNew, toCard } from 'src/pulse/new-listings';

// The جديد strip's I/O: read the candidate listings, what this user has opened and the cover photos; write a
// listingSeen row. The rules are pure, in new-listings.ts.

const LISTING_FIELDS = `id name createdAt listedAt status dealType askingPrice { amountMicros currencyCode }
  property { area { name } } sourcedBy { name { firstName lastName } } createdBy { name source }`;
const DUPLICATE = 'A duplicate entry was detected';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The ids go into a GraphQL literal, so only a UUID gets in.
const checked = (id: string) => {
  if (!UUID.test(id)) throw new Error(`not a UUID: ${id}`);
  return id;
};

type Media = { listingId: string | null; sortOrder: number | null; createdAt: string; thumbnail: { url: string | null }[] | null };

// The first public photo with a thumbnail of each listing: lowest sortOrder (none last), then the oldest.
export const readCoverUrls = async (api: Api, listingIds: string[]): Promise<Map<string, string>> => {
  const medias = await api.readWhereIn<Media>(
    'medias',
    'id listingId sortOrder createdAt thumbnail { url }',
    'listingId',
    listingIds,
    'visibility: { eq: PUBLIC } kind: { eq: PHOTO }',
  );
  const covers = new Map<string, string>();
  const order = (a: Media, b: Media) => (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) || a.createdAt.localeCompare(b.createdAt);
  for (const media of [...medias].sort(order)) {
    const url = media.thumbnail?.[0]?.url;
    if (media.listingId && url && !covers.has(media.listingId)) covers.set(media.listingId, url);
  }
  return covers;
};

export const readNewCards = async (api: Api, userId: string, now: Date): Promise<Card[]> => {
  const cutoff = new Date(now.getTime() - NEW_WINDOW_MS).toISOString();
  // A listing made or listed in the window; the exact edge, status and the seen rows are settled in selectNew.
  const rows = await api.readAll<ListingRow>('listings', LISTING_FIELDS, `{ or: [{ createdAt: { gte: "${cutoff}" } }, { listedAt: { gte: "${cutoff}" } }] }`);
  const ids = rows.map((row) => row.id);
  const seen = await api.readWhereIn<{ listingId: string }>('listingSeens', 'id listingId', 'listingId', ids, `userId: { eq: "${checked(userId)}" }`);
  const fresh = selectNew(rows, new Set(seen.map((row) => row.listingId)), now);
  const covers = await readCoverUrls(api, fresh.map((row) => row.id));
  return fresh.map((row) => toCard(row, covers.get(row.id) ?? null, now));
};

export type Viewer = { name: string; seenAt: string };

// Who has opened a listing, first to open first.
export const readSeenBy = async (api: Api, listingId: string): Promise<Viewer[]> => {
  const rows = await api.readAll<{ name: string | null; seenAt: string | null }>('listingSeens', 'name seenAt', `{ listingId: { eq: "${checked(listingId)}" } }`);
  return rows
    .map((row) => ({ name: row.name ?? '', seenAt: row.seenAt ?? '' }))
    .sort((a, b) => a.seenAt.localeCompare(b.seenAt));
};

// The signed-in user's name, for a row that says who did something.
export const userName = async (api: Api, userId: string): Promise<string> => {
  const [member] = await api.readAll<{ name: { firstName: string | null; lastName: string | null } | null }>(
    'workspaceMembers',
    'name { firstName lastName }',
    `{ userId: { eq: "${checked(userId)}" } }`,
  );
  return [member?.name?.firstName, member?.name?.lastName].filter(Boolean).join(' ').trim();
};

export type Marked = { ok: true } | { ok: false; reason: string };

// One row per (listing, user): the id comes from the pair, so a second open meets the first. A create that meets
// the row (an earlier open) restores it from the trash, in case a person deleted it, and counts as seen.
export const markSeen = async (api: Api, userId: string, listingId: string, now: Date): Promise<Marked> => {
  // The id is the front's: one that is not a UUID is a bad request, not a crash.
  if (!UUID.test(listingId)) return { ok: false, reason: 'العرض ده مش موجود' };
  const [listing] = await api.readAll<{ id: string }>('listings', 'id', `{ id: { eq: "${listingId}" } }`);
  if (!listing) return { ok: false, reason: 'العرض ده مش موجود' };
  const id = uid(`listingSeen.${listingId}.${userId}`);
  try {
    await api.createMany('ListingSeen', 'ListingSeens', [{ id, name: await userName(api, userId), listingId, userId, seenAt: now.toISOString() }]);
  } catch (error) {
    if (!String(error).includes(DUPLICATE)) throw error;
    // Restore only a row that is in the trash: a restore needs soft delete, which no team seat has (#82), and a
    // live row is already seen.
    const [row] = await api.readAll<{ deletedAt: string | null }>('listingSeens', 'deletedAt', `{ id: { eq: "${id}" }, ${WITH_DELETED} }`);
    if (row?.deletedAt) await api.gql('mutation($id: UUID!) { restoreListingSeens(filter: { id: { eq: $id } }) { id } }', { id });
  }
  return { ok: true };
};
