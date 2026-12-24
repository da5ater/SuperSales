import { cairoDay } from 'src/jobs/monthly-target';

export type PriorityCommand =
  | { action: 'read'; snapshotId?: string }
  | { action: 'mark'; buyerId: string; hot: boolean; reason: string }
  | { action: 'save' };

export type Signal = { kind: 'call' | 'viewing'; id: string; at: string; label: string };
type Choice = { at: string; by: string; hot: boolean; reason: string };
export type PriorityBuyer = {
  id: string;
  name: string;
  temperature: string | null;
  manual: boolean;
  selected: boolean;
  history: Choice[];
  signals: Signal[];
  reason: string;
  next: string;
};
export type Cohort = { total: number; observed: number; held: number; unknown: number };
type Ranking = { id: string; at: string; by: string };
export type Snapshot = Ranking & { buyers: PriorityBuyer[] };
export type Comparison = {
  id: string;
  at: string;
  until: string;
  eligible: number;
  overlap: number;
  manual: Cohort;
  evidence: Cohort;
  rows: (PriorityBuyer & { held: boolean | null; viewings: Signal[] })[];
};
export type PriorityAnswer =
  | { ok: false; reason: string }
  | { ok: true; now: string; expiresAt: string; canWrite: boolean; buyers: PriorityBuyer[]; snapshots: Ranking[]; comparison: Comparison | null };

export type PriorityPerson = {
  id: string;
  name: { firstName: string | null; lastName: string | null } | null;
  buyerStage: string | null;
  temperature: string | null;
  mergedIntoId: string | null;
  deletedAt: string | null;
};
export type PriorityCall = { id: string; personId: string; calledAt: string; outcome: string | null; updatedAt: string };
export type PriorityMark = Choice & { buyerId: string };
export type ViewingFact = { buyerId: string; viewingId: string; status: string; at: string };
export type PriorityInputs = {
  people: PriorityPerson[];
  calls: PriorityCall[];
  marks: PriorityMark[];
  facts: ViewingFact[];
};

const WINDOW = 30 * 24 * 60 * 60 * 1000;
const latest = (a: { at: string }, b: { at: string }) => Date.parse(b.at) - Date.parse(a.at);

const callLabels: Record<string, string> = {
  NO_ANSWER: 'مردش', CALL_BACK: 'نكلمه تاني', INTERESTED: 'مهتم', BOOKED: 'حجز معاد',
  NOT_INTERESTED: 'مش مهتم', WRONG_NUMBER: 'رقم غلط', SPOKE: 'اتكلمنا',
};
const viewingLabels: Record<string, string> = {
  BOOKED: 'محجوزة', CONFIRMED: 'متأكدة', DONE: 'اتعملت', CANCELLED: 'اتلغت', NO_SHOW: 'ماجاش',
};
const viewingSignal = ({ viewingId, at, status }: ViewingFact): Signal => ({
  id: viewingId, at, kind: 'viewing', label: viewingLabels[status] ?? 'حالة غير معروفة',
});

const identities = (people: PriorityPerson[]) => {
  const peopleById = new Map(people.map((person) => [person.id, person]));
  return (id: string) => {
    const seen = new Set<string>();
    let person = peopleById.get(id);
    while (person?.mergedIntoId && !seen.has(person.id)) {
      seen.add(person.id);
      person = peopleById.get(person.mergedIntoId);
    }
    return person && !person.deletedAt && !person.mergedIntoId ? person.id : null;
  };
};

export const rankBuyers = ({ people, calls, marks, facts }: PriorityInputs, now: Date): PriorityBuyer[] => {
  const time = now.getTime();
  const start = Date.parse(cairoDay(now).start);
  const recent = (at: string) => time - WINDOW < Date.parse(at) && Date.parse(at) <= time;
  const identity = identities(people);
  const eligible = people.filter((p) => identity(p.id) === p.id && p.buyerStage && !['DEAL', 'LOST'].includes(p.buyerStage));
  return eligible.map(({ id, name, temperature }) => {
    const history = marks.filter((m) => identity(m.buyerId) === id && Date.parse(m.at) <= time)
      .sort(latest).map(({ at, by, hot, reason }) => ({ at, by, hot, reason }));
    const manual = !!history[0]?.hot && Date.parse(history[0].at) >= start;
    const contacts = calls.filter((c) => identity(c.personId) === id && recent(c.calledAt) && Date.parse(c.updatedAt) <= time);
    const visits = facts.filter((f) => identity(f.buyerId) === id && recent(f.at));
    const signals: Signal[] = [
      ...contacts.map((c): Signal => ({ kind: 'call', id: c.id, at: c.calledAt, label: callLabels[c.outcome ?? ''] ?? 'من غير نتيجة' })),
      ...visits.map(viewingSignal),
    ].sort(latest);
    const positive = contacts.some((c) => c.outcome === 'INTERESTED' || c.outcome === 'BOOKED') || visits.some((v) => v.status === 'DONE');
    const negative = contacts.some((c) => c.outcome === 'WRONG_NUMBER' || c.outcome === 'NOT_INTERESTED')
      || visits.some((v) => v.status === 'CANCELLED' || v.status === 'NO_SHOW');
    const selected = positive && !negative;
    let reason = signals.length ? 'مفيش دليل كفاية على اهتمامه' : 'مفيش مكالمات أو حالات معاينة مؤرخة آخر ٣٠ يوم';
    if (selected) reason = 'اهتمام أو حجز في مكالمة أو معاينة اتعملت';
    if (negative) reason = positive ? 'أدلة متعارضة، فيه اهتمام ومعاه رفض أو تعذّر متابعة' : 'رفض أو رقم غلط أو معاينة اتلغت أو ماجاش';
    return {
      id, name: [name?.firstName, name?.lastName].join(' ').trim() || 'مشتري من غير اسم',
      temperature, manual, selected, history, signals, reason,
      next: negative ? 'راجع آخر رد وحالة المعاينة قبل المتابعة' : selected ? 'راجع العروض المناسبة لطلبه' : 'راجع طلب المشتري وحدّث البيانات الناقصة',
    };
  });
};

const summarize = (rows: Comparison['rows']): Cohort => {
  const observed = rows.filter((row) => row.held !== null);
  return { total: rows.length, observed: observed.length, held: observed.filter((row) => row.held).length, unknown: rows.length - observed.length };
};

export const compareBuyers = (snapshot: Snapshot, { people, facts }: PriorityInputs, now: Date): Comparison => {
  const start = Date.parse(snapshot.at);
  const end = start + WINDOW;
  const identity = identities(people);
  const groups = new Map<string, PriorityBuyer>();
  for (const buyer of snapshot.buyers) {
    const id = identity(buyer.id) ?? buyer.id;
    const previous = groups.get(id);
    groups.set(id, previous ? {
      ...previous, manual: previous.manual || buyer.manual, selected: previous.selected || buyer.selected,
      name: [previous.name, buyer.name].join(' / '), reason: [previous.reason, buyer.reason].join(' · '),
      next: 'راجع أدلة السجلين بعد الدمج',
      signals: [...previous.signals, ...buyer.signals].sort(latest), history: [...previous.history, ...buyer.history].sort(latest),
    } : { ...buyer, id });
  }
  const rows = Array.from(groups.values(), (buyer) => {
    const visits = facts.filter((fact) => {
      const time = Date.parse(fact.at);
      return identity(fact.buyerId) === buyer.id && start < time && time <= end && time <= now.getTime();
    });
    const complete = now.getTime() >= end && identity(buyer.id) !== null;
    return { ...buyer, held: complete ? visits.some((v) => v.status === 'DONE') : null, viewings: visits.map(viewingSignal).sort(latest) };
  });
  return {
    id: snapshot.id, at: snapshot.at, until: new Date(end).toISOString(), eligible: rows.length,
    overlap: rows.filter((row) => row.manual && row.selected).length,
    manual: summarize(rows.filter((row) => row.manual)), evidence: summarize(rows.filter((row) => row.selected)), rows,
  };
};
