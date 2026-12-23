import { randomUUID } from 'node:crypto';
import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { AREA, CALL, LISTING, LOGIC_FUNCTION, MATCH, PERSON, PERSON_B60, PROPERTY, PROPOSAL, SIGHTING, WISH, WISH_AREA } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type MatchStatus } from 'src/jobs/buyers-waiting';
import { matchFit, type OfferRow } from 'src/jobs/match';
import { type Listing, LISTING_FIELDS, listingRow, type Sighting, SIGHTING_FIELDS, sightingRow, type Wish, WISH_FIELDS, wishRow } from 'src/jobs/match-run';
import { type Outcome } from 'src/jobs/proposals';
import { STANDARD } from 'src/make-it-ours/state';
import { mayRead, readViewerAccess } from 'src/roles/viewer';

type Person = {
  name: { firstName: string; lastName: string };
  buyerStage: string | null;
  sellerStage: string | null;
  leadSource: string | null;
  followUpAt: string | null;
  moneyReadiness: string | null;
  sellFirstLeadId?: string | null;
  sellFirstLead?: { id: string; name: Person['name'] } | null;
};
type Call = { calledAt: string; channel: string; outcome: string | null };
type Match = { id: string; wishId: string; listingId: string | null; sightingId?: string | null; status: MatchStatus };
type Proposal = {
  id: string;
  proposedAt: string;
  outcome: Outcome;
  note: string | null;
  listing: { id: string; name: string | null } | null;
  createdBy: { name: string | null } | null;
};

const NEEDS = [STANDARD.person.object, CALL.object, MATCH.object, WISH.object, WISH_AREA.object, AREA.object, LISTING.object, PROPERTY.object, PROPOSAL.object];

const readContext = async (api: ReturnType<typeof createApi>, id: string, withSightings: boolean, showSale: boolean, actions: { canSchedule: boolean; canClear: boolean; canMarkReady: boolean }) => {
  const [person] = await api.readAll<Person>('people', `name { firstName lastName } buyerStage sellerStage leadSource followUpAt moneyReadiness
    ${showSale ? 'sellFirstLeadId sellFirstLead { id name { firstName lastName } }' : ''}`, `{ id: { eq: "${id}" } }`);
  if (!person) return null;

  const byBuyer = `{ buyerId: { eq: "${id}" } }`;
  const visibleMatches = withSightings ? byBuyer : `{ buyerId: { eq: "${id}" } listingId: { is: NOT_NULL } }`;
  const [wishes, matches, proposals, calls] = await Promise.all([
    api.readAll<Wish & { name: string | null; notes: string | null }>('wishes', `${WISH_FIELDS} name notes`, `{ buyerId: { eq: "${id}" } status: { eq: ACTIVE } }`),
    api.readAll<Match>('matches', `id wishId listingId status${withSightings ? ' sightingId' : ''}`, visibleMatches),
    api.readAll<Proposal & { listingId: string | null; name: string | null }>('proposals', 'id listingId name proposedAt outcome note listing { id name } createdBy { name }', byBuyer),
    api.readAll<Call>('calls', 'calledAt channel outcome', `{ personId: { eq: "${id}" } }`),
  ]);
  const active = wishes.filter((w) => w.buyer?.id === id && w.status === 'ACTIVE').map((w) => ({ ...wishRow(w), name: w.name, notes: w.notes }));
  const activeIds = new Set(active.map((w) => w.id));
  const relevant = matches.filter((m) => m.status !== 'DISMISSED' && activeIds.has(m.wishId));
  const [areas, listings, sightings] = await Promise.all([
    api.readWhereIn<{ id: string; name: string }>('areas', 'id name', 'id', active.flatMap((w) => w.areaIds)),
    api.readWhereIn<Listing & { updatedAt: string }>('listings', `${LISTING_FIELDS} updatedAt`, 'id', relevant.flatMap((m) => m.listingId ? [m.listingId] : [])),
    withSightings
      ? api.readWhereIn<Sighting & { source: string }>('sightings', `${SIGHTING_FIELDS} source`, 'id', relevant.flatMap((m) => m.sightingId && !m.listingId ? [m.sightingId] : []))
      : [],
  ]);
  const now = new Date();
  const areaName = (areaId: string | null) => areas.find((area) => area.id === areaId)?.name;
  const offers = new Map<string, { row: OfferRow; date: string; source: string | null }>();
  for (const l of listings) offers.set('listing:' + l.id, { row: listingRow(l), date: l.updatedAt, source: null });
  for (const s of sightings) offers.set('sighting:' + s.id, { row: sightingRow(s, now), date: s.seenAt, source: s.source });

  proposals.sort((a, b) => Date.parse(b.proposedAt) - Date.parse(a.proposedAt));
  return {
    person,
    ...actions,
    lastCall: calls.sort((a, b) => Date.parse(b.calledAt) - Date.parse(a.calledAt))[0] ?? null,
    history: proposals.flatMap<Proposal>(({ listingId, name, ...entry }) => {
      if (entry.listing) return [entry];
      // New saves a blank WAITING draft. A deleted listing leaves its proposal name or a recorded answer.
      if (listingId !== null || (!name?.trim() && entry.outcome === 'WAITING')) return [];
      return [{ ...entry, note: null }];
    }),
    withSightings,
    requests: active.map((wish) => ({
      id: wish.id, name: wish.name, notes: wish.notes, dealType: wish.dealType, propertyTypes: wish.propertyTypes,
      budgetMin: wish.budgetMin, budgetMax: wish.budgetMax, paymentMode: wish.paymentMode,
      areas: wish.areaIds.map(areaName).filter(Boolean),
      matches: relevant.flatMap((match) => {
        if (match.wishId !== wish.id) return [];
        const offer = offers.get(match.listingId ? 'listing:' + match.listingId : 'sighting:' + match.sightingId);
        if (!offer) return [];
        const { row, date, source } = offer;
        const conflictingDealType = row.dealType === wish.dealType ? null : row.dealType;
        return [{
          id: match.id, status: match.status, kind: row.kind, name: row.name, source, date, live: row.live,
          conflictingDealType, total: conflictingDealType ? null : row.total,
          type: row.propertyType, area: areaName(row.areaId), fit: matchFit(wish, row),
          proposal: row.kind === 'listing' ? proposals.find((p) => p.listing?.id === row.id)?.outcome : undefined,
        }];
      }),
    })),
  };
};

export type BuyerContext = NonNullable<Awaited<ReturnType<typeof readContext>>>;
export type ContextAnswer = { ok: false; reason: string } | { ok: true; context: BuyerContext };

export type SaleChange = { sellerId: string; readiness: string | null; action: 'clear' | 'ready' };
const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

const handler = async (event: RoutePayload<{ recordId?: unknown; scheduleSaleFollowUp?: unknown; saleChange?: SaleChange }>): Promise<ContextAnswer> => {
  const id = event.body?.recordId;
  if (!isId(id)) {
    return { ok: false, reason: 'اختار عميل' };
  }
  const api = createApi();
  const viewer = await readViewerAccess(api);
  const unavailable = { ok: false, reason: 'مش قادر أعرض بيانات العميل بالصلاحيات الحالية' } as const;
  if (!mayRead(viewer, NEEDS)) return unavailable;
  if (!viewer.canReadField(STANDARD.person.object, PERSON_B60.moneyReadiness)) return unavailable;
  const showSale = viewer.canReadField(STANDARD.person.object, PERSON_B60.sellFirstLead);
  const canClear = showSale && viewer.canUpdateField(STANDARD.person.object, PERSON_B60.sellFirstLead)
    && viewer.canReadField(STANDARD.person.object, PERSON_B60.saleResolutionId)
    && viewer.canUpdateField(STANDARD.person.object, PERSON_B60.saleResolutionId);
  const canMarkReady = canClear && viewer.canUpdateField(STANDARD.person.object, PERSON_B60.moneyReadiness);
  const canSchedule = showSale
    && viewer.canReadField(STANDARD.person.object, PERSON.followUpAt) && viewer.canUpdateField(STANDARD.person.object, PERSON.followUpAt);
  const change = event.body?.saleChange;
  if (change !== undefined) {
    if (!canClear || !isId(change?.sellerId) || event.body?.scheduleSaleFollowUp === true) return unavailable;
    const { readiness, action, sellerId } = change;
    if (readiness !== 'MUST_SELL_FIRST' && readiness !== 'READY' && readiness !== null) return unavailable;
    if (action !== 'clear' && !(action === 'ready' && canMarkReady && readiness === 'MUST_SELL_FIRST')) return unavailable;
    // Twenty reuses the update filter to read the event's after image. Only the winning write may match it.
    const saleResolutionId = randomUUID();
    const funds = readiness === null ? { is: 'NULL' } : { eq: readiness };
    const filter = {
      id: { eq: id }, deletedAt: { is: 'NULL' }, mergedIntoId: { is: 'NULL' },
      or: [
        { sellFirstLeadId: { eq: sellerId }, moneyReadiness: funds },
        { sellFirstLeadId: { is: 'NULL' }, moneyReadiness: action === 'ready' ? { eq: 'READY' } : funds, saleResolutionId: { eq: saleResolutionId } },
      ],
    };
    const result = await api.gql<{ updatePeople: { id: string }[] }>(`mutation($filter: PersonFilterInput!, $data: PersonUpdateInput!) {
      updatePeople(filter: $filter, data: $data) { id }
    }`, { filter, data: { sellFirstLeadId: null, saleResolutionId, ...(action === 'ready' && { moneyReadiness: 'READY' }) } });
    if (result.updatePeople.length !== 1) return { ok: false, reason: 'الرابط أو حالة الفلوس اتغيّرت. اضغط تحديث وراجع البيانات.' };
  } else if (event.body?.scheduleSaleFollowUp === true) {
    if (!canSchedule) return unavailable;
    await api.gql(`mutation($data: PersonUpdateInput!) {
      updatePeople(filter: { id: { eq: "${id}" } moneyReadiness: { eq: MUST_SELL_FIRST }
        sellFirstLeadId: { is: NULL } followUpAt: { is: NULL } }, data: $data) { id }
    }`, { data: { followUpAt: new Date().toISOString() } });
  }
  const withSightings = viewer.canRead(SIGHTING.object) && viewer.canReadField(MATCH.object, MATCH.field.sighting);
  const context = await readContext(api, id.toLowerCase(), withSightings, showSale, { canSchedule, canClear, canMarkReady });
  return context ? { ok: true, context } : unavailable;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.buyerContext,
  name: 'buyer-context',
  description: 'Compare active buyer requests with visible matches and the buyer’s recorded offer history',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/buyer-context', httpMethod: 'POST', isAuthRequired: true },
});
