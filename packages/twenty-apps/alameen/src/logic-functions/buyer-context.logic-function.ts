import { randomUUID } from 'node:crypto';
import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { applyCall, canLog, readTours } from 'src/decisions/call-actions';
import { type Command } from 'src/decisions/call-session';
import { callsReason, readBuyerToday } from 'src/decisions/buyer-today';
import { uid, AREA, CALL, GROUP_POST, LISTING, LISTING_QUESTION, PERSON_B6C, VIEWING, LOGIC_FUNCTION, MATCH, PERSON, PERSON_B60, PROPERTY, PROPOSAL, SIGHTING, WISH, WISH_AREA } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type MatchStatus } from 'src/jobs/buyers-waiting';
import { compareOffer, type OfferRow } from 'src/jobs/match';
import { type Listing, LISTING_FIELDS, listingRow, type Sighting, SIGHTING_FIELDS, sightingRow, type Wish, WISH_FIELDS, wishRow } from 'src/jobs/match-run';
import { cairoDay } from 'src/jobs/monthly-target';
import { logProposal, proposalId, proposalName, type Outcome } from 'src/jobs/proposals';
import { afterNurtureCall } from 'src/decisions/nurture';
import { STANDARD } from 'src/make-it-ours/state';
import { safeUrl } from 'src/pricing/display';
import { mayRead, readViewerAccess, type ViewerAccess } from 'src/roles/viewer';
import { callScripts } from 'src/scripts/call-evidence';
import { appliesToProperty, topicOf } from 'src/vivia/answer';
import { canReadQuestionBuyers, canReviewQuestions, completedVisit } from 'src/vivia/question-visibility';

type Person = {
  name: { firstName: string; lastName: string };
  firstMessageAt?: string | null;
  buyerStage: string | null;
  sellerStage: string | null;
  leadSource: string | null;
  bookedAt: string | null;
  lostReason: string | null;
  followUpAt: string | null;
  moneyReadiness: string | null;
  sellFirstLeadId?: string | null;
  sellFirstLead?: { id: string; name: Person['name'] } | null;
};
type Call = { manualTakeover?: boolean; callbackDueAt?: string | null; name: string | null; calledAt: string; channel: string; outcome: string | null };
type Match = { id: string; wishId: string; listingId: string | null; sightingId?: string | null; status: MatchStatus };
type Proposal = {
  id: string;
  proposedAt: string;
  outcome: Outcome;
  note: string | null;
  listing: { id: string; name: string | null } | null;
  createdBy: { name: string | null } | null;
};

type Visit = {
  id: string; buyerId: string; listingId: string | null; propertyId: string | null; status: string; startsAt: string | null;
};
type Contact = { name: Person['name'] | null } | null;
const fullName = (contact?: Contact) => [contact?.name?.firstName, contact?.name?.lastName].join(' ').trim() || null;
type Question = {
  id: string; askedById: string | null; question: string | null; answer: string | null; askedAt: string; reviewState?: string | null;
  listing: { id: string; name?: string | null; property?: { propertyType: string | null } | null } | null;
};
type QuestionListing = {
  id: string; propertyId?: string | null; property?: { name: string | null } | null;
  sourcedBy?: Contact; owner?: Contact;
};

type OpenQuestion = {
  id: string; listingId: string; listingName: string | null; question: string; askedAt: string | null;
  canReadOffices: boolean; propertyId: string | null; propertyName: string | null; sourcedBy: string | null; owner: string | null;
  visits: Pick<Visit, 'id' | 'startsAt' | 'status'>[];
};

const buyerQuestions = async (api: ReturnType<typeof createApi>, viewer: ViewerAccess, rows: Question[], buyerId: string, visits: Visit[], allowReview: boolean) => {
  const questions: OpenQuestion[] = [];
  const ids = [...new Set(rows.flatMap((row) => row.listing?.id ? [row.listing.id] : []))];
  const names = viewer.canReadField(STANDARD.person.object, STANDARD.person.fields.name);
  const field = (id: string) => viewer.canReadField(LISTING.object, id);
  const property = field(LISTING.field.property);
  const propertyName = property && viewer.canReadField(PROPERTY.object, PROPERTY.field.name);
  const owner = names && field(LISTING.field.owner);
  const sourcedBy = names && field(LISTING.field.sourcedBy);
  const listings = ids.length ? await api.readWhereIn<QuestionListing>('listings', `id
    ${property ? 'propertyId' : ''} ${propertyName ? 'property { name }' : ''}
    ${owner ? 'owner { name { firstName lastName } }' : ''}
    ${sourcedBy ? 'sourcedBy { name { firstName lastName } }' : ''}`, 'id', ids) : [];
  const byId = new Map(listings.map((listing) => [listing.id, listing]));
  for (const row of rows) {
    const { listing } = row;
    if (!listing?.id) continue;
    const details = byId.get(listing.id);
    const propertyId = property ? details?.propertyId ?? null : null;
    const linkedVisits = visits.filter((visit) => propertyId && visit.propertyId === propertyId &&
      visit.buyerId === buyerId && visit.listingId === listing.id);
    const applicable = (text: string) => {
      const topic = topicOf(text);
      return !topic || appliesToProperty(topic, listing.property?.propertyType);
    };
    if (row.question && !applicable(row.question)) continue;
    const words = new Set<string>();
    let hasWaiter = false;
    if (allowReview && row.reviewState) {
      let state;
      try { state = JSON.parse(row.reviewState); } catch { continue; }
      if (!Array.isArray(state?.waiters)) continue;
      for (const waiter of state.waiters) {
        if (waiter?.person !== buyerId) continue;
        hasWaiter = true;
        if (waiter.resolvedAt || !Array.isArray(waiter.words)) continue;
        if (waiter.viewingId && !linkedVisits.some((visit) => visit.id === waiter.viewingId && completedVisit(visit, { id: listing.id, propertyId }))) continue;
        for (const word of waiter.words) if (typeof word === 'string' && word.trim() && applicable(word)) words.add(word);
      }
    }
    // A shared topic's creation date and wording can belong to a different buyer.
    if (!hasWaiter && row.askedById === buyerId && row.question?.trim() && !row.answer?.trim()) words.add(row.question);
    if (words.size) questions.push({
      id: row.id, listingId: listing.id, listingName: field(LISTING.field.name) ? listing.name ?? null : null, question: [...words].join(' · '), askedAt: hasWaiter ? null : row.askedAt,
      canReadOffices: viewer.canRead(STANDARD.company.object),
      propertyId, propertyName: propertyName ? details?.property?.name ?? null : null,
      sourcedBy: sourcedBy ? fullName(details?.sourcedBy) : null,
      owner: owner ? fullName(details?.owner) : null,
      visits: linkedVisits.map(({ id, status, startsAt }) => ({ id, status, startsAt })),
    });
  }
  const sources = await questionSources(api, viewer, questions);
  return questions.map((q) => ({ ...q, sightings: sources.filter((source) => source.propertyId === q.propertyId) }));
};

type Link = { primaryLinkUrl: string | null } | null;
type Observation = {
  id: string; propertyId: string; source: string; seenAt?: string; recordedAt?: string;
  postUrl?: Link; poster?: Contact; createdBy?: { name: string | null } | null;
};
type Original = { id: string; sightingId: string; postedAt?: string | null; authorLink?: Link };

const questionSources = async (api: ReturnType<typeof createApi>, viewer: ViewerAccess, questions: OpenQuestion[]) => {
  const propertyIds = [...new Set(questions.flatMap((q) => q.propertyId ? [q.propertyId] : []))];
  const s = SIGHTING.field;
  const canSee = (field: string) => viewer.canReadField(SIGHTING.object, field);
  if (!propertyIds.length || !viewer.canRead(SIGHTING.object) || !canSee(s.property) || !canSee(s.source)) return [];
  const poster = canSee(s.poster) && viewer.canReadField(STANDARD.person.object, STANDARD.person.fields.name);
  const rows = await api.readWhereIn<Observation>('sightings', `id propertyId source
    ${canSee(s.seenAt) ? 'seenAt' : ''} ${canSee(s.recordedAt) ? 'recordedAt' : ''}
    ${canSee(s.postUrl) ? 'postUrl { primaryLinkUrl }' : ''} ${canSee(s.createdBy) ? 'createdBy { name }' : ''}
    ${poster ? 'poster { name { firstName lastName } }' : ''}`, 'propertyId', propertyIds, 'source: { eq: FACEBOOK_GROUP }');
  const sightings = rows.filter((row) => row.source === 'FACEBOOK_GROUP' && propertyIds.includes(row.propertyId));
  const post = GROUP_POST.field;
  const readable = (field: string) => viewer.canReadField(GROUP_POST.object, field);
  const posts = sightings.length && viewer.canRead(GROUP_POST.object) && readable(post.sighting)
    ? await api.readWhereIn<Original>('groupPosts', `id sightingId ${readable(post.postedAt) ? 'postedAt' : ''}
      ${readable(post.authorLink) ? 'authorLink { primaryLinkUrl }' : ''}`, 'sightingId', sightings.map((row) => row.id))
    : [];
  return sightings.map((row) => ({
    id: row.id, propertyId: row.propertyId,
    seenAt: canSee(s.seenAt) ? row.seenAt ?? null : null,
    recordedAt: canSee(s.recordedAt) ? row.recordedAt ?? null : null,
    recordedBy: canSee(s.createdBy) ? row.createdBy?.name?.trim() || null : null,
    poster: poster ? fullName(row.poster) : null,
    url: canSee(s.postUrl) ? safeUrl(row.postUrl?.primaryLinkUrl) : null,
    posts: posts.filter((p) => p.sightingId === row.id).map((p) => ({
      id: p.id, postedAt: readable(post.postedAt) ? p.postedAt ?? null : null,
      author: readable(post.authorLink) ? safeUrl(p.authorLink?.primaryLinkUrl) : null,
    })),
  }));
};

const NEEDS = [STANDARD.person.object, CALL.object, MATCH.object, WISH.object, WISH_AREA.object, AREA.object, LISTING.object, PROPERTY.object, PROPOSAL.object];

const readContext = async (api: ReturnType<typeof createApi>, id: string, viewer: ViewerAccess, showSale: boolean, actions: { canSchedule: boolean; canClear: boolean; canMarkReady: boolean; canOffer: boolean }, inspectToday: boolean, linkingScript: boolean) => {
  const withSightings = viewer.canRead(SIGHTING.object) && viewer.canReadField(MATCH.object, MATCH.field.sighting);
  const q = LISTING_QUESTION.field;
  const showQuestions = viewer.canRead(LISTING_QUESTION.object) && [q.question, q.answer, q.askedAt, q.askedBy, q.listing].every(
    (field) => viewer.canReadField(LISTING_QUESTION.object, field));
  const showViewings = viewer.canRead(VIEWING.object) && [VIEWING.field.buyer, VIEWING.field.startsAt, VIEWING.field.status].every(
    (field) => viewer.canReadField(VIEWING.object, field));
  const showType = viewer.canReadField(LISTING.object, LISTING.field.property) && viewer.canReadField(PROPERTY.object, PROPERTY.field.propertyType);
  const allowReview = showQuestions && canReviewQuestions(viewer);
  const allowVisits = allowReview && showViewings && canReadQuestionBuyers(viewer);
  const showCalls = [PERSON_B6C.bookedAt, PERSON.lostReason].every((field) => viewer.canReadField(STANDARD.person.object, field));
  const now = new Date();
  const [person] = await api.readAll<Person>('people', `name { firstName lastName } buyerStage sellerStage leadSource followUpAt ${viewer.canReadField(STANDARD.person.object, PERSON_B6C.firstMessageAt) ? 'firstMessageAt' : ''} ${showCalls ? 'bookedAt lostReason' : ''} moneyReadiness
    ${showSale ? 'sellFirstLeadId sellFirstLead { id name { firstName lastName } }' : ''}`, `{ id: { eq: "${id}" } mergedIntoId: { is: NULL } }`);
  if (!person) return null;

  const byBuyer = `{ buyerId: { eq: "${id}" } }`;
  const visibleMatches = withSightings ? byBuyer : `{ buyerId: { eq: "${id}" } listingId: { is: NOT_NULL } }`;
  const [wishes, matches, proposals, calls, questions, viewings] = await Promise.all([
    api.readAll<Wish & { name: string | null; notes: string | null }>('wishes', `${WISH_FIELDS} name notes`, `{ buyerId: { eq: "${id}" } status: { eq: ACTIVE } }`),
    api.readAll<Match>('matches', `id wishId listingId status${withSightings ? ' sightingId' : ''}`, visibleMatches),
    api.readAll<Proposal & { listingId: string | null; name: string | null }>('proposals', 'id listingId name proposedAt outcome note listing { id name } createdBy { name }', byBuyer),
    api.readAll<Call>('calls', `name calledAt channel outcome ${viewer.canReadField(CALL.object, uid('call.callbackDueAt')) ? 'callbackDueAt' : ''} ${viewer.canReadField(CALL.object, uid('call.manualTakeover')) ? 'manualTakeover' : ''}`, `{ personId: { eq: "${id}" } }`),
    showQuestions ? api.readAll<Question>('listingQuestions',
      `id question answer askedAt askedById ${allowReview ? 'reviewState' : ''} listing { id ${viewer.canReadField(LISTING.object, LISTING.field.name) ? 'name' : ''} ${showType ? 'property { propertyType }' : ''} }`,
      allowReview ? `{ or: [{ askedById: { eq: "${id}" } }, { reviewState: { like: "%${id}%" } }] }` : `{ askedById: { eq: "${id}" } }`) : [],
    showViewings ? api.readAll<Visit>('viewings', `id buyerId status startsAt ${allowVisits ? 'listingId propertyId' : ''}`,
      `{ buyerId: { eq: "${id}" } status: { in: [BOOKED, CONFIRMED${allowVisits ? ', DONE' : ''}] } }`) : [],
  ]);
  const bookings = viewings.filter((v) => v.buyerId === id && (v.status === 'BOOKED' || v.status === 'CONFIRMED'));
  const dayStart = Date.parse(cairoDay(now).start);
  const upcoming = bookings.flatMap((v) => v.startsAt && Date.parse(v.startsAt) >= dayStart ? [v.startsAt] : []);
  const active = wishes.filter((w) => w.buyer?.id === id && w.status === 'ACTIVE').map((w) => ({ ...wishRow(w), name: w.name, notes: w.notes }));
  const activeIds = new Set(active.map((w) => w.id));
  const relevant = matches.filter((m) => m.status !== 'DISMISSED' && activeIds.has(m.wishId));
  const [areas, listings, sightings, openQuestions] = await Promise.all([
    api.readWhereIn<{ id: string; name: string }>('areas', 'id name', 'id', active.flatMap((w) => w.areaIds)),
    api.readWhereIn<Listing & { updatedAt: string; propertyId: string | null }>('listings', `${LISTING_FIELDS} updatedAt propertyId`, 'id', relevant.flatMap((m) => m.listingId ? [m.listingId] : [])),
    withSightings
      ? api.readWhereIn<Sighting & { source: string }>('sightings', `${SIGHTING_FIELDS} source`, 'id', relevant.flatMap((m) => m.sightingId && !m.listingId ? [m.sightingId] : []))
      : [],
    buyerQuestions(api, viewer, questions, id, allowVisits ? viewings : [], allowReview),
  ]);
  calls.sort((a, b) => Date.parse(b.calledAt) - Date.parse(a.calledAt));
  const areaName = (areaId: string | null) => areas.find((area) => area.id === areaId)?.name;
  const offers = new Map<string, { row: OfferRow; date: string; source: string | null }>();
  for (const l of listings) offers.set('listing:' + l.id, { row: listingRow(l), date: l.updatedAt, source: null });
  for (const s of sightings) offers.set('sighting:' + s.id, { row: sightingRow(s, now), date: s.seenAt, source: s.source });

  proposals.sort((a, b) => Date.parse(b.proposedAt) - Date.parse(a.proposedAt) || a.id.localeCompare(b.id));
  return {
    person,
    ...actions,
    canLog: canLog(viewer),
    scripts: canLog(viewer) ? await callScripts(api, viewer, id, linkingScript) : null,
    canSetFollowUp: viewer.canUpdateField(STANDARD.person.object, PERSON.followUpAt),
    token: randomUUID(),
    team: await readTours(api, viewer, id),
    firstContact: [person.firstMessageAt, ...calls.filter((c) => c.outcome && !['NO_ANSWER', 'WRONG_NUMBER'].includes(c.outcome)).map((c) => c.calledAt)]
      .filter((at): at is string => !!at).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null,
    openQuestions,
    viewing: showViewings ? upcoming.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null : undefined,
    callsReason: showCalls ? callsReason(person, now) : null,
    today: inspectToday ? await readBuyerToday(api, viewer, id, new Set(matches.map((m) => m.id)),
      showViewings ? new Set(bookings.map((v) => v.id)) : null, now) : null,
    lastVivia: calls.find((c) => c.channel === 'VIVIA' && c.outcome && !['NO_ANSWER', 'WRONG_NUMBER'].includes(c.outcome) && Date.parse(c.calledAt) <= now.valueOf()) ?? null,
    lastTakeover: calls.find((c) => c.manualTakeover === true)?.calledAt ?? null,
    lastCall: calls[0] ?? null,
    lastExchange: calls.find((c) => c.outcome && Date.parse(c.calledAt) <= now.valueOf() && c.outcome !== 'NO_ANSWER' && c.outcome !== 'WRONG_NUMBER') ?? null,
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
        const latest = row.kind === 'listing' ? proposals.find((p) => p.listing?.id === row.id) : undefined;
        return [{
          propertyId: row.kind === 'listing' ? listings.find((l) => l.id === row.id)?.propertyId ?? null : null,
          listingId: row.kind === 'listing' ? row.id : null,
          previous: latest ? { id: latest.id, outcome: latest.outcome, proposedAt: latest.proposedAt } : null,
          id: match.id, status: match.status, kind: row.kind, name: row.name, source, date, live: row.live,
          conflictingDealType, total: conflictingDealType ? null : row.total,
          type: row.propertyType, area: areaName(row.areaId), ...compareOffer(wish, row),
          proposal: latest?.outcome,
        }];
      }),
    })),
  };
};

export type BuyerContext = NonNullable<Awaited<ReturnType<typeof readContext>>>;
export type ContextAnswer = { ok: false; reason: string } | { ok: true; context: BuyerContext };

export type OfferAction = { matchId: string; listingId: string; previous: { id: string; outcome: Outcome; proposedAt: string } | null };
export type SaleChange = { sellerId: string; readiness: string | null; action: 'clear' | 'ready' };
const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

const handler = async (event: RoutePayload<{ recordId?: unknown; command?: Command; scheduleSaleFollowUp?: unknown; saleChange?: SaleChange; offer?: OfferAction; inspectToday?: boolean }>): Promise<ContextAnswer> => {
  const id = event.body?.recordId;
  if (!isId(id)) {
    return { ok: false, reason: 'اختار عميل' };
  }
  const api = createApi();
  const viewer = await readViewerAccess(api);
  const unavailable = { ok: false, reason: 'مش قادر أعرض بيانات العميل بالصلاحيات الحالية' } as const;
  if (!mayRead(viewer, NEEDS)) return unavailable;
  if (!viewer.canReadField(STANDARD.person.object, PERSON_B60.moneyReadiness) || !viewer.canReadField(STANDARD.person.object, PERSON.followUpAt)) return unavailable;
  const showSale = viewer.canReadField(STANDARD.person.object, PERSON_B60.sellFirstLead);
  const canClear = showSale && viewer.canUpdateField(STANDARD.person.object, PERSON_B60.sellFirstLead)
    && viewer.canReadField(STANDARD.person.object, PERSON_B60.saleResolutionId)
    && viewer.canUpdateField(STANDARD.person.object, PERSON_B60.saleResolutionId);
  const canMarkReady = canClear && viewer.canUpdateField(STANDARD.person.object, PERSON_B60.moneyReadiness);
  const canSchedule = showSale
    && viewer.canReadField(STANDARD.person.object, PERSON.followUpAt) && viewer.canUpdateField(STANDARD.person.object, PERSON.followUpAt);
  const change = event.body?.saleChange;
  const offer = event.body?.offer;
  const canOffer = viewer.canUpdateField(MATCH.object, MATCH.field.status)
    && [PROPOSAL.field.name, PROPOSAL.field.buyer, PROPOSAL.field.listing, PROPOSAL.field.proposedAt, PROPOSAL.field.outcome]
      .every((field) => viewer.canUpdateField(PROPOSAL.object, field));
  const buyerId = id.toLowerCase();
  const load = (linkingScript = false) => readContext(api, buyerId, viewer, showSale, { canSchedule, canClear, canMarkReady, canOffer }, event.body?.inspectToday === true, linkingScript);
  if (event.body?.command !== undefined) {
    if (offer !== undefined || change !== undefined || event.body.scheduleSaleFollowUp || !event.body.command) return unavailable;
    const before = await load(event.body.command.action === 'log' && !!event.body.command.script?.dealId);
    if (!before) return unavailable;
    const reason = await applyCall(api, buyerId, before, event.body.command);
    if (reason) return { ok: false, reason };
    if (event.body.command.action === 'log') await afterNurtureCall(api, viewer, buyerId, new Date());
  } else if (offer !== undefined) {
    if (change !== undefined || event.body?.scheduleSaleFollowUp || !canOffer || !isId(offer?.matchId) || !isId(offer.listingId)) return unavailable;
    const before = await load();
    const match = before?.requests.flatMap((w) => w.matches).find((m) => m.id === offer.matchId && m.listingId === offer.listingId);
    if (!before || !match || !match.live || !match.fit) return unavailable;
    const previous = match.previous;
    const stale = { ok: false, reason: 'سجل العرض اتغيّر. اضغط تحديث وراجع آخر رد قبل ما تسجّل عرض تاني.' } as const;
    if (previous ? previous.id !== offer.previous?.id || previous.outcome !== offer.previous.outcome || previous.proposedAt !== offer.previous.proposedAt
      : offer.previous !== null || match.status !== 'NEW') return stale;
    const { listingId, matchId } = offer;
    const expected = proposalId(buyerId, listingId, previous?.id);
    await logProposal(api, { id: matchId, buyerId, listingId, name: proposalName(before.person.name, match.name) }, new Date(), previous?.id);
    const saved = await api.readWhereIn<{ id: string }>('proposals', 'id', 'id', [expected], `buyerId: { eq: "${buyerId}" } listingId: { eq: "${listingId}" }`);
    if (!saved.length) return stale;
    if (match.status === 'NEW') {
      await api.updateByValueIds('Match', 'Matches', [{ id: matchId, value: true }], () => ({ status: 'OFFERED' }),
        `status: { eq: NEW } buyerId: { eq: "${buyerId}" } listingId: { eq: "${listingId}" }`);
    }
  }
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
  const context = await load();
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
