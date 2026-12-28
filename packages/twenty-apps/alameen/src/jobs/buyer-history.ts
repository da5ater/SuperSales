import { BUYER_STAGES } from 'src/fields/person-stages';
import { closeRate, type CloseRate, LOST, LOST_OUTCOME, type StepRate, WON_OUTCOME } from 'src/jobs/funnel-rates';
import { cairoDay } from 'src/jobs/monthly-target';
import { type ScriptEvidence } from 'src/scripts/exposure';

export type BuyerObservation = {
  buyerId: string;
  entity: 'person' | 'call' | 'viewing' | 'deal' | 'dealPayment';
  entityId: string;
  evidenceId: string;
  occurredAt: string | null;
  kind: 'stage' | 'call' | 'booking' | 'attendance' | 'viewing' | 'deal' | 'close' | 'obligation' | 'due' | 'receipt' | 'deposit' | 'payment' | 'correction' | 'assignment' | 'exposure';
  status: string;
  from?: string | null;
  provenance: 'recorded' | 'derived' | 'unknown';
  amountMicros?: number | null;
  currency?: string | null;
  correctionOf?: string | null;
  scheduledAt?: string | null;
  assignmentId?: string;
  versionId?: string;
  variableId?: string;
  channel?: 'PHONE' | 'WHATSAPP';
  simulated?: boolean;
  evidence?: ScriptEvidence;
};

export type HistoryPerson = {
  id: string;
  name: { firstName: string; lastName: string } | null;
  buyerStage: string | null;
  mergedIntoId: string | null;
  deletedAt: string | null;
};

type Buyer = { id: string; name: string; observations: BuyerObservation[] };

export type BuyerHistory = {
  buyers: Buyer[];
  coverage: {
    start: string | null;
    end: string;
    unknown: number;
    excluded: number;
    transitions: number;
    buyers: number;
    undatedBuyers: number;
  };
  steps: StepRate[];
  total: StepRate | null;
  close: CloseRate;
};

const ladder = BUYER_STAGES.filter(([stage]) => stage !== LOST);
type Stage = (typeof ladder)[number];

const emptyRate = ([from, fromLabel]: Stage, [to, toLabel]: Stage): StepRate =>
  ({ from, fromLabel, to, toLabel, reached: 0, advanced: 0, rate: null });

const evidenceKey = (row: BuyerObservation) => `${row.kind}:${row.entity}:${row.evidenceId}`;

export const resolveBuyer = (byId: Map<string, HistoryPerson>, merges: Map<string, string>) =>
  (id: string): HistoryPerson | null => {
    const seen = new Set<string>();
    while (!seen.has(id)) {
      seen.add(id);
      const person = byId.get(id);
      const next = person ? person.mergedIntoId : merges.get(id);
      if (!next) return person && !person.deletedAt ? person : null;
      id = next;
    }
    return null;
  };

export const isPickerReceipt = (time: number) =>
  Number.isFinite(time) && new Date(time).toISOString().endsWith('T12:00:00.000Z');

export const buyerHistory = (
  people: HistoryPerson[],
  observations: BuyerObservation[],
  merges: Map<string, string>,
  now: Date,
): BuyerHistory => {
  const byId = new Map(people.map((person) => [person.id, person]));
  const keeper = resolveBuyer(byId, merges);

  const cohort = new Map<string, Buyer>();
  const include = ({ id, name }: HistoryPerson) => {
    if (!cohort.has(id)) {
      cohort.set(id, { id, name: [name?.firstName, name?.lastName].join(' ').trim(), observations: [] });
    }
  };
  for (const person of people) {
    if (!person.buyerStage) continue;
    const buyer = keeper(person.id);
    if (buyer) include(buyer);
  }

  const coverage: BuyerHistory['coverage'] = {
    start: null, end: now.toISOString(), unknown: 0, excluded: 0, transitions: 0, buyers: 0, undatedBuyers: 0,
  };
  const distinct = new Map<string, BuyerObservation>();
  for (const row of observations) distinct.set(evidenceKey(row), row);
  const timeline: BuyerObservation[] = [];
  const endOfDay = Date.parse(cairoDay(now).end);
  const firstCorrection = new Map<string, number>();
  for (const row of distinct.values()) {
    const buyer = keeper(row.buyerId);
    const time = Date.parse(row.occurredAt ?? '');
    const receipt = row.kind === 'receipt' || (row.kind === 'payment' && row.status === 'DISPUTED');
    const pickerDate = receipt && isPickerReceipt(time) && time < endOfDay;
    if (!buyer || (time > now.getTime() && !pickerDate && row.kind !== 'due') || (row.kind === 'attendance' && Date.parse(row.scheduledAt ?? '') > time)) {
      coverage.excluded++;
      continue;
    }
    if (row.kind === 'correction' && Number.isFinite(time)) {
      firstCorrection.set(row.entityId, Math.min(firstCorrection.get(row.entityId) ?? Infinity, time));
    }
    if (row.kind !== 'call') include(buyer);
    timeline.push({
      ...row,
      buyerId: buyer.id,
      entityId: row.entity === 'person' ? buyer.id : row.entityId,
      occurredAt: Number.isFinite(time) ? new Date(time).toISOString() : null,
      provenance: Number.isFinite(time) ? row.provenance : 'unknown',
    });
  }

  const orderTime = (row: BuyerObservation) => {
    if (!row.occurredAt) return Infinity;
    const at = Date.parse(row.occurredAt);
    return row.kind === 'receipt' ? Math.min(at, firstCorrection.get(row.entityId) ?? Infinity) : at;
  };
  const tieKey = (row: BuyerObservation) => row.entity === 'dealPayment' ? `payment:${row.entityId}` : evidenceKey(row);
  timeline.sort((a, b) =>
    orderTime(a) - orderTime(b)
    || tieKey(a).localeCompare(tieKey(b)));
  const decisions = new Map<string, string>();
  let datedCalls = 0;
  for (const row of timeline) {
    const buyer = cohort.get(row.buyerId);
    if (!buyer) {
      coverage.excluded++;
      continue;
    }
    buyer.observations.push(row);
    if (row.occurredAt && row.occurredAt <= coverage.end && (!coverage.start || row.occurredAt < coverage.start)) coverage.start = row.occurredAt;
    if (row.provenance === 'unknown') {
      coverage.unknown++;
      continue;
    }
    if (row.kind === 'call') {
      datedCalls++;
      decisions.set(row.entityId, row.status);
    }
  }

  const buyers = [...cohort.values()].sort((a, b) => a.id.localeCompare(b.id));
  coverage.buyers = buyers.length;
  const steps = ladder.slice(1).map((stage, index) => emptyRate(ladder[index], stage));
  const total = emptyRate(ladder[0], ladder[ladder.length - 1]);
  const rates = [...steps, total];
  for (const buyer of buyers) {
    const entries = new Map<string, { first: string; last: string }>();
    let latestStage: string | undefined;
    for (const row of buyer.observations) {
      if (row.kind !== 'stage') continue;
      latestStage = row.status;
      if (!row.occurredAt || row.provenance === 'unknown') continue;
      coverage.transitions++;
      entries.set(row.status, { first: entries.get(row.status)?.first ?? row.occurredAt, last: row.occurredAt });
    }
    const current = byId.get(buyer.id)?.buyerStage;
    if (current && current !== latestStage) {
      buyer.observations.push({
        buyerId: buyer.id, entity: 'person', entityId: buyer.id, evidenceId: `snapshot:${buyer.id}`,
        kind: 'stage', status: current, occurredAt: null, provenance: 'unknown',
      });
      coverage.unknown++;
    }
    if (!buyer.observations.some((row) => row.occurredAt && row.occurredAt <= coverage.end)) coverage.undatedBuyers++;
    for (const step of rates) {
      const start = entries.get(step.from);
      if (!start) continue;
      step.reached++;
      const end = entries.get(step.to);
      if (end && end.last > start.first) step.advanced++;
    }
  }
  for (const step of rates) step.rate = step.reached ? step.advanced / step.reached : null;

  const outcomes = { [WON_OUTCOME]: 0, [LOST_OUTCOME]: 0 };
  for (const status of decisions.values()) {
    if (status === WON_OUTCOME || status === LOST_OUTCOME) outcomes[status]++;
  }
  const close = closeRate(outcomes);
  coverage.excluded += datedCalls - close.decided;
  return { buyers, coverage, steps, total, close };
};
