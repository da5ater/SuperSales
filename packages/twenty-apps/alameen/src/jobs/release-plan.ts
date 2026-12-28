import { type CollectionReport } from 'src/jobs/collection-gap';
import { MAX_TARGET, type Rate } from 'src/jobs/monthly-plan';

type Report = Pick<CollectionReport, 'month' | 'day' | 'days' | 'target' | 'worksheet'>;
export type Stage = 'close' | 'held' | 'qualified' | 'viewers';
export type Assumptions = Record<Stage | 'commission' | 'pipeline' | 'other' | 'yield' | 'capacity' | 'lag', string>;

export type ReelCohort = Record<
  'source' | 'start' | 'end' | 'through' | 'deals' | 'held' | 'qualified' | 'viewers' | 'releases', string
>;

export const releaseDefaults = ({ worksheet: { assumptions } }: Report): Assumptions => ({
  pipeline: '0', other: '0', commission: String(assumptions.commission),
  close: String(assumptions.close), held: String(assumptions.held),
  qualified: '', viewers: '', yield: '', capacity: '3', lag: '7',
});

const number = (value: string) => {
  const normalized = value.trim().replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.').replace(/٬/g, ',');
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(normalized)
    ? Number(normalized.replace(/,/g, '')) : NaN;
};
const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
const date = (value: string) => /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value;

type Evidence = { state: 'missing' | 'invalid' | 'immature' | 'mature'; rates: Partial<Record<Stage, Rate>> };

const measure = (cohort: ReelCohort | undefined, today: string, lag: number): Evidence => {
  if (!cohort) return { state: 'missing', rates: {} };
  const { source, start, end, through } = cohort;
  const [releases, viewers, qualified, held, deals] =
    [cohort.releases, cohort.viewers, cohort.qualified, cohort.held, cohort.deals]
      .map((value) => value.trim() ? number(value) : null);
  const buyers = [viewers, qualified, held, deals].filter((n): n is number => n !== null);
  const invalid: Evidence = { state: 'invalid', rates: {} };
  if (!source.trim() || ![start, end, through].every(date) || start > end || end > through || through > today
    || buyers.some((n, i) => !count(n) || (i > 0 && n > buyers[i - 1]))
    || (releases !== null && (!count(releases) || releases === 0))) return invalid;
  const rates: Evidence['rates'] = {};
  if (releases && viewers !== null) rates.viewers = { reached: releases, advanced: viewers };
  if (viewers && qualified !== null) rates.qualified = { reached: viewers, advanced: qualified };
  if (qualified && held !== null) rates.held = { reached: qualified, advanced: held };
  if (held && deals !== null) rates.close = { reached: held, advanced: deals };
  if (!Object.keys(rates).length) return invalid;
  // UTC date-only parsing counts Cairo civil days across daylight saving changes.
  const mature = Date.parse(through) - Date.parse(end) >= lag * 86_400_000;
  return { state: mature ? 'mature' : 'immature', rates };
};

type Week = { start: number; end: number; shoots: number[]; releases: number[] };
const calendar = ({ month, day, days }: Report, releases: number, perShoot: number, capacity: number, lag: number) => {
  const weeks: Week[] = [];
  const deadline = days - lag;
  let remaining = releases;
  let shoots = 0;
  let stock = 0;
  const first = new Date(month + '-01').getUTCDay();
  for (let current = day; current <= deadline && remaining; current++) {
    const saturday = (first + current - 1) % 7 === 6;
    if (current === day || saturday) {
      weeks.push({ start: current, end: current, shoots: [], releases: [] });
    }
    const week = weeks[weeks.length - 1];
    week.end = current;
    const releaseSlots = Math.min(remaining, deadline - current + 1);
    if (week.shoots.length < capacity && stock < releaseSlots) {
      week.shoots.push(current);
      shoots++;
      stock += perShoot;
    }
    if (stock) {
      week.releases.push(current);
      stock--;
      remaining--;
    }
  }
  return { deadline, weeks, missingReleases: remaining, missingShoots: Math.ceil(releases / perShoot) - shoots };
};

const roundUp = (value: number) => Math.ceil(value - Math.min(1e-7, Number.EPSILON * value * 4));
export const releasePlan = (report: Report, draft: Assumptions, cohort?: ReelCohort) => {
  const { gap, mode } = report.worksheet;
  const cash = mode === 'cash';
  const today = report.month + '-' + String(report.day).padStart(2, '0');
  const lag = number(draft.lag);
  const evidence = measure(cohort, today, lag);
  const pipeline = number(draft.pipeline);
  const other = number(draft.other);
  const valid = (value: number) => cash ? value >= 0 && value <= MAX_TARGET : count(value);
  const remainder = (gap ?? 0) - pipeline - other;
  const marketing = gap === 0 ? 0 : gap === null || !valid(pipeline) || !valid(other) ? null
    : remainder <= Number.EPSILON * (report.target ?? gap) * 2 ? 0 : remainder;
  const base = { marketing, evidence, pipeline, other };
  if (marketing === null) return { ...base, status: 'gap' } as const;
  if (marketing === 0) {
    const zero = { deals: 0, held: 0, qualified: 0, viewers: 0, releases: 0, shoots: 0 };
    return { ...base, status: 'covered', actions: zero } as const;
  }
  const capacity = number(draft.capacity);
  const perShoot = number(draft.yield);
  const commission = cash ? number(draft.commission) : 1;
  if (!count(lag) || !count(capacity) || capacity > 7) return { ...base, status: 'calendar' } as const;
  if (evidence.state === 'invalid') return { ...base, status: 'cohort' } as const;
  const measured = evidence.state === 'mature' ? evidence.rates : {};
  const rate = (stage: Stage) => {
    const observation = measured[stage];
    if (observation) return observation.advanced / observation.reached;
    return number(draft[stage]) / (stage === 'viewers' ? 1 : 100);
  };
  const factors = { close: rate('close'), held: rate('held'), qualified: rate('qualified'), viewers: rate('viewers') };
  for (const stage of ['viewers', 'qualified', 'held', 'close'] as const) {
    if (measured[stage]?.advanced === 0) return { ...base, status: 'zero', stage } as const;
  }
  for (const stage of ['close', 'held', 'qualified', 'viewers'] as const) {
    const value = factors[stage];
    if (!(value > 0 && value <= (stage === 'viewers' ? MAX_TARGET : 1))) {
      return { ...base, status: 'assumption', stage } as const;
    }
  }
  if (!(commission >= 0.01 && commission <= MAX_TARGET) || !count(perShoot) || !perShoot) {
    return { ...base, status: 'production' } as const;
  }
  const deals = marketing / commission;
  const held = deals / factors.close;
  const qualified = held / factors.held;
  const viewers = qualified / factors.qualified;
  const releases = viewers / factors.viewers;
  const shoots = releases / perShoot;
  const raw = { deals, held, qualified, viewers, releases, shoots };
  const actions = {
    deals: roundUp(deals), held: roundUp(held), qualified: roundUp(qualified),
    viewers: roundUp(viewers), releases: roundUp(releases), shoots: roundUp(shoots),
  };
  if (!Object.values(actions).every(count)) return { ...base, status: 'overflow' } as const;
  return {
    ...base, status: 'ready', raw, actions, factors, commission, perShoot,
    calendar: calendar(report, actions.releases, perShoot, capacity, lag),
  } as const;
};
