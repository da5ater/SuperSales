import { type Api, type PayloadOf } from 'src/command-center/contract';
import { type crm } from 'src/command-center/modules/crm.module';
import { SELLER_STAGES } from 'src/fields/person-stages';
import { CALL, DEAL, DEAL_PAYMENT, DEAL_VARIABLE, OPS_EVENT, PERSON, PERSON_B64, uid, VARIABLE, VIEWING } from 'src/ids';
import { egpAmount, egpMoney, type Money, WITH_DELETED } from 'src/jobs/api';
import { buyerHistory, resolveBuyer, type BuyerHistory, type BuyerObservation, type HistoryPerson } from 'src/jobs/buyer-history';
import { collectionDate } from 'src/jobs/collection-gap';
import { confirmedPayoutIds, receiptEvidence } from 'src/jobs/commission';
import { type Purpose, type Stage } from 'src/jobs/deal-money';
import { endToEndRate, type FunnelRates, stepRates } from 'src/jobs/funnel-rates';
import { STANDARD } from 'src/make-it-ours/state';
import { type ViewerAccess } from 'src/roles/viewer';
import { matchesLink, readEvidence, type ScriptLink, scriptLink, scriptLinkId } from 'src/scripts/exposure';

type Person = HistoryPerson & { sellerStage: string | null };
type Call = { scriptEvidence?: string | null; id: string; personId: string | null; calledAt: string | null; outcome: string | null };
type Viewing = { id: string; updatedAt: string | null; buyerId: string | null; status: string; startsAt: string | null };
type Deal = { partnerTermsHistory?: string | null; id: string; buyerId: string | null; stage: Stage; agreedAt: string | null; collectionDueDate: string | null; buyerExpected?: Money; sellerExpected?: Money };
type Payment = {
  id: string;
  dealId: string | null;
  purpose: Purpose | null;
  amount: Money;
  paidAt: string | null;
  receiptHistory?: string | null;
};
const types = ['person.merged', 'lead.stage_changed', 'viewing.created', 'viewing.status'] as const;
type EventType = typeof types[number];
type EventRow = {
  [K in EventType]: { id: string; eventType: `crm.${K}`; subjectId: string; actorId: string | null; personId: string | null; occurredAt: string | null; payload: PayloadOf<typeof crm, K> };
}[EventType];

const money = (amount: Money) => ({
  currency: amount?.currencyCode ?? null,
  amountMicros: amount?.amountMicros == null ? null : Number(amount.amountMicros),
});

export const paymentObservations = (buyerId: string, payment: Payment, through = Date.now()): BuyerObservation[] => {
  const { id, purpose, amount, paidAt } = payment;
  const source = { buyerId, entity: 'dealPayment', entityId: id, status: purpose ?? 'UNKNOWN' } as const;
  const commission = purpose === 'BUYER_COMMISSION' || purpose === 'SELLER_COMMISSION';
  const changes = commission ? receiptEvidence(egpAmount(amount), payment.receiptHistory, through).history : [];
  if (!changes) return [{
    ...source, kind: 'payment', status: 'DISPUTED', evidenceId: id, occurredAt: paidAt, provenance: 'unknown',
  }];
  const rows: BuyerObservation[] = [{
    ...source, evidenceId: id, occurredAt: paidAt, provenance: paidAt ? 'recorded' : 'unknown',
    kind: commission ? 'receipt' : purpose === 'DEPOSIT' ? 'deposit' : 'payment',
    ...money(changes.length ? egpMoney(changes[0].before) : amount),
  }];
  for (const change of changes) {
    rows.push({
      ...source, evidenceId: `${id}:${change.id}`, occurredAt: change.at, provenance: 'recorded',
      kind: 'correction', correctionOf: id, ...money(egpMoney(change.after)),
    });
  }
  return rows;
};

export type ViewingEvent = Extract<EventRow, { eventType: 'crm.viewing.created' | 'crm.viewing.status' }>;

const viewingObservation = (viewing: Viewing, buyerId: string, through: number | null, event?: ViewingEvent): BuyerObservation => {
  const { status, startsAt } = event?.payload ?? viewing;
  const visit = Date.parse(startsAt ?? '');
  const held = status === 'DONE' && through !== null && visit <= through;
  const booking = status === 'BOOKED' || status === 'CONFIRMED';
  return {
    buyerId, entity: 'viewing', entityId: viewing.id, evidenceId: event?.id ?? viewing.id,
    status, scheduledAt: startsAt, kind: held ? 'attendance' : booking ? 'booking' : 'viewing',
    occurredAt: event ? event.occurredAt : held ? startsAt : null,
    provenance: event ? 'recorded' : held ? 'derived' : 'unknown',
  };
};

export const viewingObservations = (
  viewings: Viewing[], events: Iterable<ViewingEvent>, keeper: ReturnType<typeof resolveBuyer>, journalThrough: number | null,
): BuyerObservation[] => {
  const observations: BuyerObservation[] = [];
  const visitEvents = new Map<string, ViewingEvent[]>();
  for (const event of events) {
    const { viewingId } = event.payload;
    const rows = visitEvents.get(viewingId) ?? [];
    rows.push(event);
    visitEvents.set(viewingId, rows);
  }
  const eventTime = (row: ViewingEvent) => {
    const time = Date.parse(row.occurredAt ?? '');
    return Number.isFinite(time) ? time : Infinity;
  };
  for (const viewing of viewings) {
    const { buyerId, id, status, startsAt } = viewing;
    if (!buyerId) continue;
    const currentBuyer = keeper(buyerId);
    if (!currentBuyer) continue;
    const rows = visitEvents.get(id) ?? [];
    rows.sort((a, b) => eventTime(a) - eventTime(b) || a.id.localeCompare(b.id));
    let latest: ViewingEvent['payload'] | undefined;
    let booked = false;
    const lastEdit = Date.parse(viewing.updatedAt ?? '');
    let through: number | null = journalThrough !== null && Number.isFinite(lastEdit) ? Math.min(lastEdit, journalThrough) : null;
    for (const event of rows) {
      const payload = event.payload;
      if (payload.buyerId === null || keeper(event.personId ?? event.subjectId) !== currentBuyer) {
        through = null;
        continue;
      }
      const change = event.eventType === 'crm.viewing.status' ? event.payload : undefined;
      const edit = change && !change.statusChanged;
      const row = viewingObservation(viewing, buyerId, edit ? null : Date.parse(event.occurredAt ?? ''), event);
      const previousBuyer = change?.previousBuyerId;
      const sameBuyer = previousBuyer === undefined || (previousBuyer !== null && keeper(previousBuyer) === currentBuyer);
      const repointed = edit && previousBuyer && previousBuyer !== currentBuyer.id && sameBuyer
        && (change.previousStartsAt === undefined || change.previousStartsAt === payload.startsAt);
      const prior = change?.previousStatus ?? (repointed ? payload.status : undefined);
      if (!booked && sameBuyer && (prior === 'BOOKED' || prior === 'CONFIRMED')) {
        observations.push({
          ...row, evidenceId: id, kind: 'booking', status: prior, occurredAt: null, provenance: 'unknown',
          scheduledAt: change?.previousStartsAt === undefined && repointed ? payload.startsAt : change?.previousStartsAt ?? null,
        });
        booked = true;
      }
      if (edit) {
        through = repointed && through !== null && payload.startsAt === startsAt && payload.status === status
          ? Math.min(through, Date.parse(event.occurredAt ?? ''))
          : null;
        if (!latest && row.kind !== 'booking') continue;
        if (repointed && row.kind === 'booking') {
          latest = payload;
          continue;
        }
        if (latest && (latest.status !== payload.status || latest.startsAt === payload.startsAt)) continue;
      } else {
        through = null;
      }
      if (row.kind === 'booking') {
        const explicit = event.eventType === 'crm.viewing.created' || (payload.statusChanged && payload.status === 'BOOKED');
        if (!booked && !explicit) {
          observations.push({ ...row, evidenceId: id, status: 'BOOKED', occurredAt: null, provenance: 'unknown' });
        }
        if (booked || !explicit) row.kind = 'viewing';
        booked = true;
      }
      observations.push(row);
      latest = payload;
    }
    if (latest?.status === status && latest.startsAt === startsAt) continue;
    const snapshot = viewingObservation(viewing, buyerId, through);
    if (snapshot.kind === 'booking' && booked) snapshot.kind = 'viewing';
    observations.push(snapshot);
  }
  return observations;
};

export const viewingUpdatedAt = 'e24b072a-d2f6-541e-b88e-7da046521e46';
const personDeletedAt = '20202020-e01d-4144-9d44-789abcdefabc';
const amountFields = '{ amountMicros currencyCode }';

const funnelAccess = (viewer: ViewerAccess) => {
  const readable = (object: string, ...fields: string[]) =>
    viewer.canRead(object) && fields.every((id) => viewer.canReadField(object, id));
  const sources = readable(STANDARD.person.object, STANDARD.person.fields.name, PERSON.buyerStage, PERSON.sellerStage, PERSON_B64.mergedInto, personDeletedAt)
    && readable(CALL.object, CALL.field.person, CALL.field.calledAt, CALL.field.outcome);

  const scripts = readable(CALL.object, uid('call.scriptEvidence')) && readable(VARIABLE.object, uid('variable.scriptDraft'), uid('variable.scriptRevision'));
  const visits = readable(VIEWING.object, VIEWING.field.buyer, VIEWING.field.startsAt, VIEWING.field.status, viewingUpdatedAt);
  const journal = readable(OPS_EVENT.object, OPS_EVENT.field.eventType, OPS_EVENT.field.subjectId, OPS_EVENT.field.actorId, OPS_EVENT.field.person, OPS_EVENT.field.occurredAt, OPS_EVENT.field.payload);
  const dealAccess = readable(DEAL.object, DEAL.field.buyer, DEAL.field.stage, DEAL.field.agreedAt);
  const due = dealAccess && viewer.canReadField(DEAL.object, DEAL.field.collectionDueDate);
  const link = DEAL_VARIABLE.field;
  const canReadLinks = scripts && dealAccess && readable(DEAL_VARIABLE.object, link.deal, link.variable, link.shown, link.name);
  const terms = dealAccess && readable(DEAL.object, DEAL.field.buyerExpected, DEAL.field.sellerExpected);
  const paymentAccess = dealAccess && viewer.canReadField(DEAL.object, DEAL.field.partnerTermsHistory)
    && readable(DEAL_PAYMENT.object, DEAL_PAYMENT.field.deal, DEAL_PAYMENT.field.purpose,
      DEAL_PAYMENT.field.paidAt, DEAL_PAYMENT.field.amount, DEAL_PAYMENT.field.receiptHistory);
  return { sources, visits, journal, dealAccess, due, terms, paymentAccess, scripts, canReadLinks };
};

export const canMeasureFunnel = (viewer: ViewerAccess): boolean => {
  const { sources, visits, journal, dealAccess } = funnelAccess(viewer);
  return sources && visits && journal && dealAccess;
};

export const readFunnel = async (
  api: Pick<Api, 'readAll' | 'readWhereIn'>, viewer: ViewerAccess, now: Date,
): Promise<{ rates: FunnelRates | null; history: BuyerHistory | null }> => {
  const { sources, visits, journal, dealAccess, due, terms, paymentAccess, scripts, canReadLinks } = funnelAccess(viewer);
  if (!sources) return { rates: null, history: null };
  const eventTypes = types.filter((type) => visits || !type.startsWith('viewing.')).map((type) => `crm.${type}`);
  const payoutHistory = paymentAccess ? ' partnerTermsHistory' : '';
  const expected = terms ? `buyerExpected ${amountFields} sellerExpected ${amountFields}` : '';
  const [people, calls, events, viewings, deals, payments] = await Promise.all([
    api.readAll<Person>('people', 'id name { firstName lastName } buyerStage sellerStage mergedIntoId deletedAt', `{ ${WITH_DELETED} }`),
    api.readAll<Call>('calls', 'id personId calledAt outcome' + (scripts ? ' scriptEvidence' : '')),
    journal ? api.readWhereIn<EventRow>('opsEvents', 'id eventType subjectId actorId personId occurredAt payload', 'eventType', eventTypes) : [],
    visits ? api.readAll<Viewing>('viewings', 'id buyerId status startsAt updatedAt') : [],
    dealAccess ? api.readAll<Deal>('deals', `id buyerId stage agreedAt ${expected}${payoutHistory}${due ? ' collectionDueDate' : ''}`) : [],
    paymentAccess ? api.readAll<Payment>('dealPayments', `id dealId purpose paidAt amount ${amountFields} receiptHistory`) : [],
  ]);

  const observations: BuyerObservation[] = [];
  const merges = new Map<string, string>();
  const viewingEvents: ViewingEvent[] = [];
  const distinctEvents = new Map(events.map((event) => [event.id, event]));
  for (const event of distinctEvents.values()) {
    if (event.eventType !== 'crm.person.merged' || event.payload?.v !== 1 || !event.subjectId || !event.id) continue;
    if (!(Date.parse(event.occurredAt ?? '') <= now.getTime())) continue;
    merges.set(event.payload.duplicateId, event.subjectId);
  }
  const keepers = new Set(merges.values());
  for (const person of people) {
    if (person.mergedIntoId) keepers.add(person.mergedIntoId);
  }
  for (const event of distinctEvents.values()) {
    const { subjectId: buyerId, occurredAt, id } = event;
    if (event.payload?.v !== 1 || !buyerId || !id || event.eventType === 'crm.person.merged') continue;
    if (event.eventType === 'crm.lead.stage_changed') {
      const { side, from, to } = event.payload;
      if (side !== 'buyer' || from === to) continue;
      // Merges fill an empty keeper stage without a member. A retry can finish the merge long after that edit.
      const possibleCopy = !from && !event.actorId && keepers.has(buyerId);
      observations.push({
        buyerId, entity: 'person', entityId: buyerId, evidenceId: id, occurredAt, kind: 'stage',
        from, status: to ?? 'CLEARED', provenance: possibleCopy ? 'unknown' : 'recorded',
      });
    } else {
      if (Date.parse(occurredAt ?? '') > now.getTime()) continue;
      viewingEvents.push(event);
    }
  }
  const keeper = resolveBuyer(new Map(people.map((person) => [person.id, person])), merges);
  for (const row of viewingObservations(viewings, viewingEvents, keeper, journal ? now.getTime() : null)) observations.push(row);
  const linkIds = canReadLinks ? calls.filter((call) => call.scriptEvidence).map((call) => scriptLinkId(call.id)) : [];
  const links = linkIds.length ? await api.readWhereIn<ScriptLink>('dealVariables', 'id name dealId variableId shown', 'id', linkIds) : [];
  const byId = new Map(links.map((row) => [row.id, row]));
  for (const { id, personId, outcome, calledAt, scriptEvidence } of calls) {
    observations.push({
      buyerId: personId ?? '', entity: 'call', entityId: id, evidenceId: id, occurredAt: calledAt,
      kind: 'call', status: outcome ?? 'UNKNOWN', provenance: outcome ? 'recorded' : 'unknown',
    });
    if (!scripts || !scriptEvidence || !personId) continue;
    const evidence = readEvidence(scriptEvidence, id);
    if (!evidence || keeper(evidence.buyerId)?.id !== keeper(personId)?.id) continue;
    const { variableId, versionId, assignmentId, words, whatsapp } = evidence;
    const source = {
      buyerId: personId, entity: 'call', entityId: id, occurredAt: evidence.calledAt,
      provenance: 'recorded', variableId, versionId, assignmentId,
    } as const;
    if (evidence.dealId && (!matchesLink(scriptLink(evidence), byId.get(scriptLinkId(id)))
      || !deals.some((deal) => deal.id === evidence.dealId && deal.buyerId === personId))) evidence.dealId = '';
    observations.push({ ...source, kind: 'assignment', evidenceId: id, status: 'ASSIGNED', evidence });
    if (words) observations.push({
      ...source, kind: 'exposure', evidenceId: id + '.phone', status: 'PHONE', channel: 'PHONE', simulated: false,
    });
    if (whatsapp) observations.push({
      ...source, kind: 'exposure', evidenceId: id + '.whatsapp', status: 'SIMULATED_WHATSAPP', channel: 'WHATSAPP', simulated: true,
    });
  }

  const dealBuyers = new Map<string, string>();
  for (const { id, buyerId, stage, agreedAt, collectionDueDate, buyerExpected, sellerExpected } of deals) {
    if (!buyerId) continue;
    dealBuyers.set(id, buyerId);
    const source = { buyerId, entity: 'deal', entityId: id, evidenceId: id } as const;
    observations.push({ ...source, occurredAt: agreedAt, kind: 'deal', status: 'AGREED', provenance: 'recorded' });
    const date = due && collectionDate(collectionDueDate);
    if (date && stage !== 'FELL_THROUGH') {
      observations.push({
        ...source, occurredAt: `${date}T12:00:00.000Z`, kind: 'due', status: 'COLLECTION_DUE', provenance: 'recorded',
      });
    }
    if (stage !== 'AGREED') {
      observations.push({
        ...source, evidenceId: `${id}.stage`, occurredAt: null, kind: stage === 'CLOSED' ? 'close' : 'deal', status: stage, provenance: 'unknown',
      });
    }
    for (const [status, amount] of [['BUYER_COMMISSION', buyerExpected], ['SELLER_COMMISSION', sellerExpected]] as const) {
      if (!amount || Number(amount.amountMicros) <= 0) continue;
      observations.push({
        ...source, evidenceId: `${id}.${status}`, occurredAt: agreedAt, kind: 'obligation', status, provenance: 'derived', ...money(amount),
      });
    }
  }
  const payouts = confirmedPayoutIds(deals);
  for (const payment of payments) {
    if (payouts.has(payment.id) && (payment.purpose !== 'PARTNER_PAYOUT' || payouts.get(payment.id) !== payment.dealId)) continue;
    const buyerId = payment.dealId && dealBuyers.get(payment.dealId);
    if (buyerId) observations.push(...paymentObservations(buyerId, payment, now.getTime()));
  }

  const history = buyerHistory(people, observations, merges, now);
  const sellers: Record<string, number> = {};
  for (const { sellerStage, deletedAt } of people) {
    if (sellerStage && !deletedAt) sellers[sellerStage] = (sellers[sellerStage] ?? 0) + 1;
  }
  return {
    history,
    rates: {
      buyer: history.steps, buyerTotal: history.total, close: history.close,
      seller: stepRates(SELLER_STAGES, sellers), sellerTotal: endToEndRate(SELLER_STAGES, sellers),
    },
  };
};
