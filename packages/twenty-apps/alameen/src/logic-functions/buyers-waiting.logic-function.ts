import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LISTING, LOGIC_FUNCTION, MATCH, PROPERTY, SIGHTING, WISH } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type WaitingBuyer, type WaitingMatch, waitingBuyers } from 'src/jobs/buyers-waiting';
import { mayRead, readViewerAccess } from 'src/roles/viewer';
import { STANDARD } from 'src/make-it-ours/state';

// POST /s/buyers-waiting `{ kind: 'listing' | 'property', recordId }`: the buyers waiting on that listing, or on
// any listing or sighting of that property (#66). Answers `{ ok, buyers }`; the rule is src/jobs/buyers-waiting.ts.
// Used by مستنيين ده on the Listing and Property pages.

type Kind = 'listing' | 'property';
type Answer = { ok: boolean; reason?: string; buyers: WaitingBuyer[] };
type MatchRecord = Omit<WaitingMatch, 'buyer'> & {
  buyer: { id: string; buyerStage: string | null; name: { firstName: string | null; lastName: string | null } | null } | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MATCH_FIELDS = 'status fit buyer { id buyerStage name { firstName lastName } } wish { status } listing { status }';
// The read runs with the caller's role, and selecting a relation he can't read fails the whole read: a caller
// who can't read sightings gets the listing matches without it (their offer is the listing).
const matchFields = (withSightings: boolean) => (withSightings ? `${MATCH_FIELDS} sighting { seenAt }` : MATCH_FIELDS);

const toWaiting = (m: MatchRecord): WaitingMatch => ({
  ...m,
  buyer: m.buyer && { id: m.buyer.id, buyerStage: m.buyer.buyerStage, name: [m.buyer.name?.firstName, m.buyer.name?.lastName].filter(Boolean).join(' ').trim() },
});

// What a caller must be able to read to see the answer (#82): the matches, their buyers and wishes, and the
// listing or the property. Matches through a sighting count only for a caller who may read sightings.
const NEEDS = [MATCH.object, WISH.object, LISTING.object, STANDARD.person.object];

const withNoSighting = (matches: MatchRecord[]) => matches.map((match) => ({ ...match, sighting: match.sighting ?? null }));

// The recordId is checked as a UUID before it goes into a GraphQL literal.
const readMatches = async (api: ReturnType<typeof createApi>, kind: Kind, recordId: string, withSightings: boolean): Promise<MatchRecord[]> => {
  const fields = matchFields(withSightings);
  if (kind === 'listing') return withNoSighting(await api.readAll<MatchRecord>('matches', fields, `{ listingId: { eq: "${recordId}" } }`));
  const ofProperty = `{ propertyId: { eq: "${recordId}" } }`;
  const [listings, sightings] = await Promise.all([
    api.readAll<{ id: string }>('listings', 'id', ofProperty),
    withSightings ? api.readAll<{ id: string }>('sightings', 'id', ofProperty) : [],
  ]);
  const [viaListings, viaSightings] = await Promise.all([
    api.readWhereIn<MatchRecord>('matches', fields, 'listingId', listings.map((l) => l.id)),
    api.readWhereIn<MatchRecord>('matches', fields, 'sightingId', sightings.map((s) => s.id)),
  ]);
  return withNoSighting([...viaListings, ...viaSightings]);
};

const handler = async (event: RoutePayload<{ kind?: unknown; recordId?: unknown }>): Promise<Answer> => {
  const { kind, recordId } = event.body ?? {};
  if ((kind !== 'listing' && kind !== 'property') || typeof recordId !== 'string' || !UUID.test(recordId)) {
    return { ok: false, reason: 'الطلب مش مظبوط', buyers: [] };
  }
  const api = createApi();
  const viewer = await readViewerAccess(api);
  if (!mayRead(viewer, kind === 'listing' ? NEEDS : [...NEEDS, PROPERTY.object])) return { ok: false, reason: 'مش مسموحلك تشوف ده', buyers: [] };
  const matches = await readMatches(api, kind, recordId, viewer.canRead(SIGHTING.object));
  return { ok: true, buyers: waitingBuyers(matches.map(toWaiting), new Date()) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.buyersWaiting,
  name: 'buyers-waiting',
  description: 'Lists the buyers whose open matches wait on a listing or on any offer of a property',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/buyers-waiting', httpMethod: 'POST', isAuthRequired: true },
});
