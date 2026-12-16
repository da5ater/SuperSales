// The numbers القمع's charts cannot show because they divide (B11, #50): how many people moved on from each step,
// and how many decided calls ended in a booking.

type StageRow = readonly [key: string, label: string, color: string];

export type StepRate = {
  from: string;
  to: string;
  fromLabel: string;
  toLabel: string;
  reached: number;
  advanced: number;
  // null when nobody reached the step
  rate: number | null;
};

export type CloseRate = { won: number; lost: number; decided: number; rate: number | null; significant: boolean };
export type FunnelRates = { buyer: StepRate[]; seller: StepRate[]; buyerTotal: StepRate | null; sellerTotal: StepRate | null; close: CloseRate };

export const LOST = 'LOST';
// Call.outcome values: BOOKED is a call that ended in a booked appointment, NOT_INTERESTED one that ended in no.
export const WON_OUTCOME = 'BOOKED';
export const LOST_OUTCOME = 'NOT_INTERESTED';
// Fewer decided calls than this is noise (#50: close rate is significant after 30+).
export const SIGNIFICANT_CALLS = 30;

const divide = (advanced: number, reached: number) => (reached > 0 ? advanced / reached : null);

// Without stage history only the current stage is known, so a person "reached" every step up to theirs. A LOST
// person only counts toward the first step: they started, and where they dropped is not recorded.
export const stepRates = (stages: readonly StageRow[], counts: Record<string, number>): StepRate[] => {
  const ladder = stages.filter(([key]) => key !== LOST);
  const reachedAt = (index: number) =>
    ladder.slice(index).reduce((sum, [key]) => sum + (counts[key] ?? 0), 0) + (index === 0 ? (counts[LOST] ?? 0) : 0);

  return ladder.slice(0, -1).map(([from, fromLabel], index) => {
    const [to, toLabel] = ladder[index + 1];
    const reached = reachedAt(index);
    const advanced = reachedAt(index + 1);
    return { from, to, fromLabel, toLabel, reached, advanced, rate: divide(advanced, reached) };
  });
};

// First step to last step in one number; null for a ladder with fewer than two steps.
export const endToEndRate = (stages: readonly StageRow[], counts: Record<string, number>): StepRate | null => {
  const steps = stepRates(stages, counts);
  if (steps.length === 0) return null;
  const first = steps[0];
  const last = steps[steps.length - 1];
  return { ...first, to: last.to, toLabel: last.toLabel, advanced: last.advanced, rate: divide(last.advanced, first.reached) };
};

export const closeRate = (outcomeCounts: Record<string, number>): CloseRate => {
  const won = outcomeCounts[WON_OUTCOME] ?? 0;
  const lost = outcomeCounts[LOST_OUTCOME] ?? 0;
  const decided = won + lost;
  return { won, lost, decided, rate: divide(won, decided), significant: decided >= SIGNIFICANT_CALLS };
};

// The counts come from Twenty's group-by: one request per grouped field, run side by side. Twenty refuses a
// document with the same root field twice even under aliases (checkDuplicateRootResolvers), so a per-stage
// totalCount document cannot work, and two `peopleGroupBy` cannot share one either.
type Side = 'buyer' | 'seller';
export type Counts = Record<Side | 'outcome', Record<string, number>>;
export type GroupRow = { totalCount: number; groupByDimensionValues: readonly (string | null)[] };

export const COUNT_REQUESTS = [
  { key: 'buyer', plural: 'people', field: 'buyerStage' },
  { key: 'seller', plural: 'people', field: 'sellerStage' },
  { key: 'outcome', plural: 'calls', field: 'outcome' },
] as const satisfies readonly { key: keyof Counts; plural: string; field: string }[];

export const groupByQuery = (plural: string, field: string): string =>
  `{ ${plural}GroupBy(groupBy: [{ ${field}: true }]) { totalCount groupByDimensionValues } }`;

// One group per value; the empty group (not a buyer, no outcome yet) is left out.
export const countsFromGroups = (rows: readonly GroupRow[]): Record<string, number> =>
  Object.fromEntries(
    rows.flatMap((row) => {
      const value = row.groupByDimensionValues[0];
      return typeof value === 'string' ? [[value, row.totalCount]] : [];
    }),
  );

export const funnelRates = (buyerStages: readonly StageRow[], sellerStages: readonly StageRow[], counts: Counts): FunnelRates => ({
  buyer: stepRates(buyerStages, counts.buyer),
  seller: stepRates(sellerStages, counts.seller),
  buyerTotal: endToEndRate(buyerStages, counts.buyer),
  sellerTotal: endToEndRate(sellerStages, counts.seller),
  close: closeRate(counts.outcome),
});
