import { type createApi } from 'src/jobs/api';
import { trustBadge, type VisitPhoto } from 'src/trust/badge';

// Recomputes trustedUntil (the موثّق badge's end date, src/trust/badge.ts) for some listings, or all, and writes
// only the ones that changed: listings with the same end date share one update of up to 200 ids. trustedUntil is
// the only field written, and no trigger listens to it, so a write never starts another run.

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'readWhereIn' | 'updateByValueIds'>;
type Listing = {
  id: string;
  status: string;
  dealType: string | null;
  lastConfirmedAt: string | null;
  visitedAt: string | null;
  visitPhoto: VisitPhoto;
  visitApprovedFor: string | null;
  trustedUntil: string | null;
  property: { papersCheckedAt: string | null } | null;
};

const LISTING_FIELDS = 'id status dealType lastConfirmedAt visitedAt visitPhoto { fileId } visitApprovedFor trustedUntil property { papersCheckedAt }';

// Which listings: these ids, the listings of these properties, or every listing (a backfill, or a repair after the
// switch was off).
export type TrustScope = { listings: readonly string[] } | { properties: readonly string[] } | 'all';

const readListings = (api: Api, scope: TrustScope) => {
  if (scope === 'all') return api.readAll<Listing>('listings', LISTING_FIELDS);
  if ('listings' in scope) return scope.listings.length ? api.readWhereIn<Listing>('listings', LISTING_FIELDS, 'id', scope.listings) : Promise.resolve([]);
  return scope.properties.length ? api.readWhereIn<Listing>('listings', LISTING_FIELDS, 'propertyId', scope.properties) : Promise.resolve([]);
};

const sameMoment = (stored: string | null, computed: string | null) =>
  stored === computed || (stored !== null && computed !== null && Date.parse(stored) === Date.parse(computed));

const computeChanges = async (api: Api, scope: TrustScope, now: Date) => {
  const listings = await readListings(api, scope);
  const changes = listings.flatMap((listing) => {
    const { trustedUntil } = trustBadge({ ...listing, papersCheckedAt: listing.property?.papersCheckedAt ?? null }, now);
    const value = trustedUntil?.toISOString() ?? null;
    return sameMoment(listing.trustedUntil, value) ? [] : [{ id: listing.id, value }];
  });
  return { changes, read: listings.length };
};

// Passes at most: one, and a re-read after each pass that wrote.
const MAX_PASSES = 3;

// Two edits in a row start two runs, and the last to write need not be the last to read, so a run that wrote reads
// its listings again and writes until a read after its own write agrees (as readiness-run.ts does). A guard filter
// cannot do it: Twenty 2.9 breaks a DATE_TIME eq filter on an app object (B17).
export const runTrust = async (api: Api, scope: TrustScope, now: Date) => {
  let current = scope;
  let read = 0;
  let written = 0;
  let passes = 0;

  while (passes < MAX_PASSES) {
    passes++;
    const result = await computeChanges(api, current, now);
    if (passes === 1) read = result.read;
    if (!result.changes.length) break;
    const ids = await api.updateByValueIds('Listing', 'Listings', result.changes, (value) => ({ trustedUntil: value }));
    written += ids.length;
    current = { listings: result.changes.map((change) => change.id) };
  }
  return { read, written, passes };
};
