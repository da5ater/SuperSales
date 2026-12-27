import { validate } from 'uuid';

import { amount, type Money } from 'src/jobs/api';
import { receiptEvidence } from 'src/jobs/commission';
import { type Draft } from 'src/scripts/draft';
import { matchesLink, readEvidence, type ScriptLink, scriptLink } from 'src/scripts/exposure';

export type Arm = 'free' | 'paid';
export type Enrollment = {
  callId: string;
  buyerId: string;
  calledAt: string;
  versionId: string;
  arm: Arm;
  eligible: true;
  qualified: boolean;
  offered: boolean;
  declined: boolean;
  collected: boolean;
  viewingId: string;
  travel: number;
  time: number;
};
export type StudyAction = { action: 'study'; key: string; revision: string; versionId: string; enrollment?: Enrollment };
export type StudyReply = { ok: false } | { ok: true; study: Comparison; revision: string };
export type Call = { id: string; personId: string; calledAt: string; channel: string; outcome: string; scriptEvidence: string };
export type Visit = { id: string; buyerId: string; status: string; startsAt: string; createdAt: string };
export type Deal = { id: string; buyerId: string; stage: string; dealType: string; agreedAt: string };
export type Receipt = { id: string; receiptHistory?: string | null; dealId: string; paidAt: string; amount: Money; purpose: string };
type Sources = { calls: Call[]; visits: Visit[]; deals: Deal[]; links: ScriptLink[]; payments: Receipt[] };
type Approval = NonNullable<Draft['approved']>;
const totals = () => ({
  eligible: 0, exposed: 0, qualified: 0, offered: 0, declined: 0, booked: 0, attended: 0, noShows: 0,
  sales: 0, commission: 0, fees: 0, travel: 0, time: 0,
});
export type Totals = ReturnType<typeof totals>;
type Candidate = Pick<Enrollment, 'callId' | 'buyerId' | 'calledAt'> & { exposed: boolean; visits: Visit[] };
export type Comparison = {
  calls: Candidate[];
  pending: (Candidate & { enrollment: Enrollment })[];
  records: (Enrollment & { status: string; dealId: string })[];
  totals: Record<Arm, Totals>;
  gaps: { missing: number; mismatched: number; duplicate: number; outside: number; pending: number };
};

const cost = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000;
export const validEnrollment = (row: Enrollment) =>
  !!row && Object.keys(row).length === 13 && validate(row.callId) && validate(row.versionId) && validate(row.buyerId)
  && typeof row.calledAt === 'string' && (row.arm === 'free' || row.arm === 'paid') && row.eligible === true
  && [row.offered, row.qualified, row.declined, row.collected].every((value) => typeof value === 'boolean')
  && (row.viewingId === '' || validate(row.viewingId)) && cost(row.travel) && cost(row.time)
  && (!row.declined || row.offered) && (!row.viewingId || (row.offered && !row.declined))
  && (!row.collected || (row.arm === 'paid' && !!row.viewingId));

const duplicates = (ids: string[]) => {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) repeated.add(id);
    seen.add(id);
  }
  return repeated;
};

const cairoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
export const compare = (draft: Draft, approval: Approval, sources: Sources, now: number): Comparison => {
  const { calls, visits, deals, links, payments } = sources;
  const { versionId, approvedAt, fields } = approval;
  const inWindow = (date: string, after: string, through = now) => {
    const time = Date.parse(date);
    if (!(time >= Date.parse(after) && time <= through)) return false;
    const day = cairoDay.format(time);
    return day >= fields.startsOn && day <= fields.endsOn;
  };
  const gaps = { missing: 0, mismatched: 0, duplicate: 0, outside: 0, pending: 0 };
  const result: Comparison = { calls: [], pending: [], records: [], totals: { free: totals(), paid: totals() }, gaps };
  const entries = (draft.study ?? []).filter((row) => row?.versionId === versionId);
  const duplicateBuyers = duplicates(entries.map((row) => row.buyerId));
  const duplicateCalls = duplicates(calls.map((call) => call.id));
  const duplicatePayments = duplicates(payments.map((payment) => payment.id));
  const assignments = new Set(entries.map((row) => row.callId));
  for (const call of calls) {
    const evidence = readEvidence(call.scriptEvidence, call.id);
    if (evidence?.versionId !== versionId && !assignments.has(call.id)) continue;
    if (duplicateCalls.has(call.id)) {
      gaps.duplicate++;
      continue;
    }
    if (!evidence || evidence.versionId !== versionId || evidence.variableId !== draft.variableId
      || evidence.script !== fields.script || evidence.buyerId !== call.personId || call.channel !== 'PHONE'
      || !call.outcome || (call.outcome === 'NO_ANSWER' && (evidence.words || evidence.whatsapp))
      || Date.parse(evidence.calledAt) !== Date.parse(call.calledAt)) {
      gaps.mismatched++;
      continue;
    }
    const { buyerId, calledAt, dealId } = evidence;
    if (!inWindow(calledAt, approvedAt)) {
      gaps.outside++;
      continue;
    }
    const exposed = Boolean(evidence.words);
    const options = visits.filter((visit) => visit.buyerId === buyerId && inWindow(visit.createdAt, calledAt)
      && inWindow(visit.startsAt, visit.createdAt, Infinity));
    const rows = entries.filter((row) => row.callId === call.id);
    if (rows.length > 1 || duplicateBuyers.has(buyerId)) {
      gaps.duplicate++;
      continue;
    }
    const [row] = rows;
    if (!row) {
      if (!entries.some((entry) => entry.buyerId === buyerId)) {
        result.calls.push({ callId: call.id, buyerId, calledAt, exposed, visits: options });
      }
      continue;
    }
    if (!validEnrollment(row) || row.buyerId !== buyerId || row.calledAt !== calledAt
      || (!exposed && (row.qualified || row.offered))) {
      gaps.mismatched++;
      continue;
    }
    const sum = result.totals[row.arm];
    sum.eligible++;
    sum.exposed += Number(exposed);
    sum.qualified += Number(row.qualified);
    sum.offered += Number(row.offered);
    sum.declined += Number(row.declined);
    sum.travel += row.travel;
    sum.time += row.time;
    const record = { ...row, status: '', dealId: '' };
    result.records.push(record);
    if (row.viewingId) {
      const matching = visits.filter((visit) => visit.id === row.viewingId);
      const [visit] = matching;
      if (!visit) gaps.missing++;
      else if (matching.length > 1) gaps.duplicate++;
      else if (visit.buyerId !== buyerId) gaps.mismatched++;
      else if (!options.includes(visit)) gaps.outside++;
      else {
        sum.booked++;
        sum.fees += row.collected ? 1000 : 0;
        const finished = visit.status === 'DONE' || visit.status === 'NO_SHOW';
        if (finished && Date.parse(visit.startsAt) > now) gaps.outside++;
        else {
          record.status = visit.status;
          sum.attended += Number(visit.status === 'DONE');
          sum.noShows += Number(visit.status === 'NO_SHOW');
          if (!finished && visit.status !== 'CANCELLED') gaps.pending++;
        }
      }
    } else if (row.offered && !row.declined) {
      gaps.pending++;
      result.pending.push({ callId: call.id, buyerId, calledAt, exposed, visits: options, enrollment: row });
    }
    if (!dealId) continue;
    const dealRows = deals.filter((deal) => deal.id === dealId);
    const [deal] = dealRows;
    const expected = scriptLink(evidence);
    const saved = links.filter((link) => link.id === expected.id);
    if (!deal || !saved.length) { gaps.missing++; continue; }
    if (saved.length > 1 || dealRows.length > 1) { gaps.duplicate++; continue; }
    if (deal.buyerId !== buyerId || !matchesLink(expected, saved[0])) { gaps.mismatched++; continue; }
    if (!inWindow(deal.agreedAt, calledAt)) { gaps.outside++; continue; }
    if (deal.dealType !== 'SALE') continue;
    record.dealId = dealId;
    sum.sales += Number(deal.stage === 'CLOSED');
    for (const payment of payments) {
      if (payment.dealId !== dealId || !['BUYER_COMMISSION', 'SELLER_COMMISSION'].includes(payment.purpose)) continue;
      if (duplicatePayments.has(payment.id)) { gaps.duplicate++; continue; }
      const paid = Date.parse(payment.paidAt);
      const pickerDay = Number.isFinite(paid) && new Date(paid).toISOString().endsWith('T12:00:00.000Z')
        ? cairoDay.format(paid) : null;
      const inPeriod = pickerDay
        ? pickerDay >= cairoDay.format(Date.parse(deal.agreedAt)) && pickerDay <= cairoDay.format(now) && pickerDay <= fields.endsOn
        : inWindow(payment.paidAt, deal.agreedAt);
      if (!inPeriod) { gaps.outside++; continue; }
      const micros = Number(payment.amount?.amountMicros);
      const { history } = receiptEvidence(amount(payment.amount), payment.receiptHistory, now);
      if (!history || payment.amount?.currencyCode !== 'EGP' || !Number.isSafeInteger(micros) || (micros === 0 && !history.length)) {
        gaps.mismatched++;
        continue;
      }
      sum.commission += micros;
    }
  }
  for (const row of entries) if (!calls.some((call) => call.id === row.callId)) gaps.missing++;
  for (const sum of Object.values(result.totals)) sum.commission /= 1_000_000;
  return result;
};
