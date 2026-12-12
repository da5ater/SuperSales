import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type WaitingBuyer, type WaitingMatch, waitingBuyers } from 'src/jobs/buyers-waiting';

// POST /s/buyers-waiting `{ kind: 'listing' | 'property', recordId }`: the buyers waiting on that listing, or on
// any listing or sighting of that property (#66). Answers `{ ok, buyers }`; the rule is src/jobs/buyers-waiting.ts.
// Used by مستنيين ده on the Listing and Property pages.

type Kind = 'listing' | 'property';
type Answer = { ok: boolean; reason?: string; buyers: WaitingBuyer[] };
type MatchRecord = Omit<WaitingMatch, 'buyer'> & {
  buyer: { id: string; buyerStage: string | null; name: { firstName: string | null; lastName: string | null } | null } | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MATCH_FIELDS = 'status fit buyer { id buyerStage name { firstName lastName } } wish { status } listing { status } sighting { seenAt }';

const toWaiting = (m: MatchRecord): WaitingMatch => ({
  ...m,
  buyer: m.buyer && { id: m.buyer.id, buyerStage: m.buyer.buyerStage, name: [m.buyer.name?.firstName, m.buyer.name?.lastName].filter(Boolean).join(' ').trim() },
});

// The recordId is checked as a UUID before it goes into a GraphQL literal.
const readMatches = async (kind: Kind, recordId: string): Promise<MatchRecord[]> => {
  const api = createApi();
  if (kind === 'listing') return api.readAll<MatchRecord>('matches', MATCH_FIELDS, `{ listingId: { eq: "${recordId}" } }`);
  const ofProperty = `{ propertyId: { eq: "${recordId}" } }`;
  const [listings, sightings] = await Promise.all([api.readAll<{ id: string }>('listings', 'id', ofProperty), api.readAll<{ id: string }>('sightings', 'id', ofProperty)]);
  const [viaListings, viaSightings] = await Promise.all([
    api.readWhereIn<MatchRecord>('matches', MATCH_FIELDS, 'listingId', listings.map((l) => l.id)),
    api.readWhereIn<MatchRecord>('matches', MATCH_FIELDS, 'sightingId', sightings.map((s) => s.id)),
  ]);
  return [...viaListings, ...viaSightings];
};

const handler = async (event: RoutePayload<{ kind?: unknown; recordId?: unknown }>): Promise<Answer> => {
  const { kind, recordId } = event.body ?? {};
  if ((kind !== 'listing' && kind !== 'property') || typeof recordId !== 'string' || !UUID.test(recordId)) {
    return { ok: false, reason: 'الطلب مش مظبوط', buyers: [] };
  }
  return { ok: true, buyers: waitingBuyers((await readMatches(kind, recordId)).map(toWaiting), new Date()) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.buyersWaiting,
  name: 'buyers-waiting',
  description: 'Lists the buyers whose open matches wait on a listing or on any offer of a property',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/buyers-waiting', httpMethod: 'POST', isAuthRequired: true },
});
