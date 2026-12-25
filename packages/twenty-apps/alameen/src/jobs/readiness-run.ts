import { chunks, type createApi } from 'src/jobs/api';
import { type MediaRow } from 'src/vivia/media';
import { readiness, type Readiness, type ReadinessListing, type ReadinessProperty } from 'src/vivia/readiness';

// Recomputes viviaReady, viviaMissing and viviaProgress for some listings, or all, and writes only the ones that
// changed: listings with the same result share one update of up to 200 ids. Only these fields are written, and
// no readiness trigger listens to any, so a write never starts another run.

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'updateByValue'>;
type Listing = ReadinessListing & { propertyId: string | null; viviaReady: boolean; viviaMissing: string[] | null; viviaProgress: number | null; viviaCheckedAt: string | null };
type Property = ReadinessProperty & { id: string };

const LISTING_FIELDS = 'id askingPrice { amountMicros } lastConfirmedAt propertyId viviaReady viviaMissing viviaProgress viviaCheckedAt';
const PROPERTY_FIELDS = 'id propertyType area { id } sizeM2 rooms floor finishing licenceStatus frontage permittedUse irrigation roadAccess';
const MEDIA_FIELDS = 'id listingId visibility kind stage shot checksum deletedAt file { fileId }';

const idIn = (field: string, ids: readonly string[]) => `{ ${field}: { in: ${JSON.stringify(ids)} } }`;

// Every row of `plural` whose `field` is one of `ids`, MAX_ROWS ids per query.
const readWhereIn = async <T>(api: Api, plural: string, fields: string, field: string, ids: readonly string[]): Promise<T[]> =>
  (await Promise.all(chunks([...new Set(ids)]).map((chunk) => api.readAll<T>(plural, fields, idIn(field, chunk))))).flat();

const same = (stored: Listing, computed: Readiness) =>
  stored.viviaReady === computed.ready &&
  stored.viviaProgress !== null &&
  Math.abs(stored.viviaProgress - computed.progress) < 1e-9 &&
  [...(stored.viviaMissing ?? [])].sort().join() === [...computed.missing].sort().join();

// Passes at most: one, and a re-read after each pass that wrote.
const MAX_PASSES = 3;

const computeChanges = async (api: Api, scope: 'all' | readonly string[], now: Date, refresh: boolean) => {
  const listings =
    scope === 'all' ? await api.readAll<Listing>('listings', LISTING_FIELDS) : await readWhereIn<Listing>(api, 'listings', LISTING_FIELDS, 'id', scope);
  const properties = new Map(
    (await readWhereIn<Property>(api, 'properties', PROPERTY_FIELDS, 'id', listings.flatMap((l) => (l.propertyId ? [l.propertyId] : [])))).map((p) => [p.id, p]),
  );
  const media = await readWhereIn<MediaRow>(api, 'medias', MEDIA_FIELDS, 'listingId', listings.map((l) => l.id));

  const changes = listings.flatMap((listing) => {
    const property = listing.propertyId ? (properties.get(listing.propertyId) ?? null) : null;
    const computed = readiness(listing, property, media.filter((m) => m.listingId === listing.id), now);
    return listing.viviaCheckedAt && !refresh && same(listing, computed) ? [] : [{ id: listing.id, value: computed }];
  });
  return { changes, read: { listings: listings.length, properties: properties.size, media: media.length } };
};

// Runs overlap (twenty photos dropped at once start dozens), and the last to write need not be the last to
// read, so a run that wrote reads its listings again and writes until a read after its own write agrees: the
// last writer always checks, so a stale result never stays. A guard filter cannot do it: Twenty has no
// equality filter on a multi-select (viviaMissing). Runs that still disagree after MAX_PASSES are left to the
// nightly run.
export const runReadiness = async (api: Api, scope: 'all' | readonly string[], now: Date, refresh = false) => {
  let ids = scope;
  let read: Awaited<ReturnType<typeof computeChanges>>['read'] | null = null;
  let written = 0;
  let passes = 0;

  while (passes < MAX_PASSES) {
    passes++;
    const pass = await computeChanges(api, ids, now, refresh && passes === 1);
    read ??= pass.read;
    if (pass.changes.length === 0) break;
    written += await api.updateByValue('Listing', 'Listings', pass.changes, ({ ready, missing, progress }) => ({ viviaReady: ready, viviaMissing: missing, viviaProgress: progress, viviaCheckedAt: now.toISOString() }));
    ids = pass.changes.map((c) => c.id);
  }

  return { read: read!, written, passes };
};

// The listings of a property, for the property trigger.
export const listingsOfProperty = async (api: Api, propertyId: string) =>
  (await api.readAll<{ id: string }>('listings', 'id', `{ propertyId: { eq: ${JSON.stringify(propertyId)} } }`)).map((l) => l.id);
