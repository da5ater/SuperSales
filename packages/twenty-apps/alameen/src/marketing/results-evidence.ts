import { type createApi, egpAmount, type Money, WITH_DELETED } from 'src/jobs/api';
import { type HistoryPerson, isPickerReceipt, resolveBuyer } from 'src/jobs/buyer-history';
import { type ViewingEvent, viewingObservations } from 'src/jobs/buyer-observations';
import { confirmedPayoutIds, receiptEvidence } from 'src/jobs/commission';
import { cairoDayKey } from 'src/jobs/monthly-target';
import type { Enquiry } from 'src/marketing/enquiry';
import type { Cut, Path, Results } from 'src/marketing/results-contract';

type Event = {
  id: string; eventType: 'crm.lead.stage_changed' | 'crm.person.merged'; subjectId: string; actorId: string | null; occurredAt: string;
  listingId?: string; propertyId?: string; personId?: string;
  payload: { v: number; duplicateId?: string; side?: string; from?: string; to?: string };
};
type VisitEvent = ViewingEvent & { listingId?: string; propertyId?: string };
type Link = { id: string; buyerId: string; listingId: string; propertyId: string };
type Visit = Link & { status: string; startsAt: string; updatedAt: string | null };
type Deal = Link & { stage: string; agreedAt: string; partnerTermsHistory: string | null };
type Payment = { id: string; dealId: string; purpose: string; paidAt: string; amount: Money; receiptHistory: string | null };

export const readSources = async (api: ReturnType<typeof createApi>, threads: Enquiry[], listingId: string) => {
  const [people, events, visits, deals] = await Promise.all([
    api.readAll<HistoryPerson>('people', 'id name { firstName lastName } mergedIntoId deletedAt', `{ ${WITH_DELETED} }`),
    api.readWhereIn<Event | VisitEvent>('opsEvents', 'id eventType subjectId actorId listingId propertyId personId occurredAt payload', 'eventType',
      ['crm.lead.stage_changed', 'crm.person.merged', 'crm.viewing.created', 'crm.viewing.status']),
    api.readWhereIn<Visit>('viewings', 'id buyerId listingId propertyId status startsAt updatedAt', 'id',
      [...new Set(threads.flatMap((row) => 'viewingId' in row ? [row.viewingId] : []))]),
    api.readAll<Deal>('deals', 'id buyerId listingId propertyId stage agreedAt partnerTermsHistory'),
  ]);
  const sales = deals.filter((deal) => deal.listingId === listingId && deal.stage === 'CLOSED');
  const payments = await api.readWhereIn<Payment>('dealPayments',
    'id dealId purpose paidAt amount { amountMicros currencyCode } receiptHistory', 'dealId', sales.map((sale) => sale.id));
  return { people, events, visits, sales, payments, payouts: confirmedPayoutIds(deals) };
};

type Sources = Awaited<ReturnType<typeof readSources>>;
const time = (at?: string) => Date.parse(at ?? '');
const chronological = (a: Event, b: Event) => time(a.occurredAt) - time(b.occurredAt);

export const attribute = (report: Results, threads: Enquiry[], propertyId: string, sources: Sources) => {
  const { startsOn, endsOn, updatedAt, listingId, cuts } = report;
  const { people, events, visits, sales, payments, payouts } = sources;
  const eligible = (at: string | undefined, after: string, through = time(updatedAt)) => {
    if (!(time(at) >= time(after) && time(at) <= through)) return false;
    const day = cairoDayKey(at ?? null);
    return day !== null && day >= startsOn && day <= endsOn;
  };
  const eligibleReceipt = (paidAt: string, agreedAt: string, firstCorrection?: string) => {
    const picker = isPickerReceipt(time(paidAt));
    if (firstCorrection && time(firstCorrection) < time(paidAt)) {
      return picker && cairoDayKey(firstCorrection) === cairoDayKey(paidAt) && eligible(firstCorrection, agreedAt);
    }
    const today = picker && cairoDayKey(paidAt) === cairoDayKey(updatedAt);
    return eligible(paidAt, agreedAt, today ? time(paidAt) : time(updatedAt));
  };
  const merges = new Map<string, string>();
  const viewingEvents = new Map<string, VisitEvent>();
  const transitions = new Map<string, Event[]>();
  for (const event of events) {
    if (!event.id || !event.subjectId || event.payload?.v !== 1) continue;
    if (event.eventType === 'crm.person.merged' && event.payload.duplicateId && time(event.occurredAt) <= time(updatedAt)) {
      merges.set(event.payload.duplicateId, event.subjectId);
    }
    if (event.eventType === 'crm.viewing.created' || event.eventType === 'crm.viewing.status') viewingEvents.set(event.id, event);
  }
  const keeper = resolveBuyer(new Map(people.map((person) => [person.id, person])), merges);
  const matchesEvent = (event: Event | VisitEvent, buyerId: string) =>
    (!event.listingId || event.listingId === listingId) && (!event.propertyId || event.propertyId === propertyId)
    && keeper(event.subjectId)?.id === buyerId && (!event.personId || keeper(event.personId)?.id === buyerId);
  const keepers = new Set([...merges.values(), ...people.map((row) => row.mergedIntoId)]);
  for (const event of events) {
    if (event.eventType !== 'crm.lead.stage_changed' || !event.id || event.payload?.v !== 1) continue;
    const { side, from, to } = event.payload;
    if (side !== 'buyer' || to !== 'QUALIFIED' || from === to || (!from && !event.actorId && keepers.has(event.subjectId))) continue;
    const buyer = keeper(event.subjectId);
    if (!buyer || !matchesEvent(event, buyer.id)) continue;
    const rows = transitions.get(buyer.id) ?? [];
    rows.push(event);
    transitions.set(buyer.id, rows);
  }

  const observations = viewingObservations(visits, viewingEvents.values(), keeper, time(updatedAt));
  const latest = new Map(observations.map((row) => [row.entityId, row]));
  const candidates: { cut: Cut; path: Path }[] = [];
  for (const thread of threads) {
    const { receipt, conversationId } = thread;
    const { version, acceptedAt } = receipt;
    const cut = cuts.find((item) => item.cutId === receipt.cutId);
    const post = cut?.posts.find((item) => item.receipt.version === version)?.receipt;
    if (!cut || !post || post.id !== receipt.id || post.listingId !== receipt.listingId || post.acceptedAt !== acceptedAt ||
        post.publisher !== receipt.publisher || post.campaignId !== receipt.campaignId || post.account !== receipt.account || post.channel !== receipt.channel) {
      report.unknown++;
      continue;
    }
    const buyer = keeper(thread.buyerId);
    const turns = thread.turns.filter((turn) => eligible(turn.receivedAt, acceptedAt))
      .sort((a, b) => time(a.receivedAt) - time(b.receivedAt));
    const first = turns[0];
    if (!buyer || !first?.receivedAt) {
      cut.gaps.push({ step: 'enquiries', id: conversationId });
      continue;
    }
    const { id: buyerId, name } = buyer;
    const path: Path = {
      buyerId, name: [name?.firstName, name?.lastName].join(' ').trim(), conversationId, postId: post.id, version, credit: 'direct',
      records: { enquiries: [{ id: first.messageId, at: first.receivedAt, entity: 'person' }],
        replies: [], qualified: [], held: [], closed: [], commission: [] },
    };
    candidates.push({ cut, path });
    const { records } = path;
    const reply = turns.find((turn) => turn.reply && turn.receivedAt && eligible(turn.repliedAt, turn.receivedAt));
    if (!reply?.repliedAt) {
      if ('viewingId' in thread || transitions.has(buyerId) || thread.turns.some((turn) => turn.reply)) cut.gaps.push({ step: 'replies', id: conversationId });
      continue;
    }
    records.replies.push({ id: reply.messageId, at: reply.repliedAt, entity: 'person' });
    const qualified = (transitions.get(buyerId) ?? []).filter((event) => eligible(event.occurredAt, records.replies[0].at))
      .sort(chronological)[0];
    if (!qualified) {
      if ('viewingId' in thread || transitions.has(buyerId)) cut.gaps.push({ step: 'qualified', id: buyerId });
      continue;
    }
    records.qualified.push({ id: qualified.id, at: qualified.occurredAt, entity: 'opsEvent', inferred: !qualified.listingId });
    if (!('viewingId' in thread)) continue;
    const linked = (item: Link) => item.listingId === listingId && item.propertyId === propertyId && keeper(item.buyerId)?.id === buyerId;
    const visit = visits.find((item) => item.id === thread.viewingId);
    if (!visit || !linked(visit)) {
      cut.gaps.push({ step: 'held', id: thread.viewingId });
      continue;
    }
    if (visit.status !== 'DONE') continue;
    const held = latest.get(visit.id);
    const event = held && viewingEvents.get(held.evidenceId);
    if (held?.kind !== 'attendance' || held.scheduledAt !== visit.startsAt || !held.occurredAt
      || !eligible(visit.startsAt, qualified.occurredAt) || !eligible(held.occurredAt, visit.startsAt)
      || (event && (!matchesEvent(event, buyerId) || (event.payload.buyerId && keeper(event.payload.buyerId)?.id !== buyerId)))) {
      cut.gaps.push({ step: 'held', id: visit.id });
      continue;
    }
    records.held.push({ id: visit.id, at: held.occurredAt, entity: 'viewing' });
    for (const deal of sales.filter(linked)) {
      if (!eligible(deal.agreedAt, held.occurredAt)) {
        cut.gaps.push({ step: 'closed', id: deal.id });
        continue;
      }
      records.closed.push({ id: deal.id, at: deal.agreedAt, entity: 'deal', inferred: true });
      for (const payment of payments) {
        const { id, paidAt, amount, purpose, receiptHistory } = payment;
        if (payment.dealId !== deal.id || payouts.has(id) || !['BUYER_COMMISSION', 'SELLER_COMMISSION'].includes(purpose)
          || records.commission.some((item) => item.id === id)) continue;
        const micros = Number(amount?.amountMicros);
        const { history } = receiptEvidence(egpAmount(amount), receiptHistory, time(updatedAt));
        if (!eligibleReceipt(paidAt, deal.agreedAt, history?.[0]?.at) || amount?.currencyCode !== 'EGP' || amount.amountMicros == null ||
            !Number.isSafeInteger(micros) || !history || (!micros && !history.length)) {
          cut.gaps.push({ step: 'commission', id });
          continue;
        }
        const later = history.find(({ at }) => (cairoDayKey(at) ?? '') > endsOn);
        records.commission.push({ id, at: paidAt, entity: 'dealPayment', inferred: true, amount: later ? Math.round(later.before * 1e6) : micros });
      }
    }
  }

  const depth = (row: Path) => Object.values(row.records).filter((records) => records.length).length;
  candidates.sort(({ path: a }, { path: b }) => depth(b) - depth(a)
    || time(a.records.enquiries[0].at) - time(b.records.enquiries[0].at) || a.version.localeCompare(b.version));
  const credited = new Map<string, Cut>();
  for (const { cut, path } of candidates) {
    if (!credited.has(path.buyerId)) credited.set(path.buyerId, cut);
    if (credited.get(path.buyerId) !== cut) path.credit = 'assisted';
    cut.paths.push(path);
  }
};
