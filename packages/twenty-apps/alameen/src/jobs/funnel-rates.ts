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
export const OUTCOMES = [WON_OUTCOME, LOST_OUTCOME] as const;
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

// One request for every count: an aliased totalCount per stage of each side and per outcome. The alias carries
// what it counts (`b_STARTED`), so the answer needs no second lookup.
type Side = 'buyer' | 'seller';
const PREFIX = { buyer: 'b', seller: 's', outcome: 'c' } as const;

export const countsQuery = (buyerStages: readonly StageRow[], sellerStages: readonly StageRow[]): string => {
  const aliased = (prefix: string, plural: string, field: string, keys: readonly string[]) =>
    keys.map((key) => `${prefix}_${key}: ${plural}(filter: { ${field}: { eq: ${key} } }) { totalCount }`);
  return `{ ${[
    ...aliased(PREFIX.buyer, 'people', 'buyerStage', buyerStages.map(([key]) => key)),
    ...aliased(PREFIX.seller, 'people', 'sellerStage', sellerStages.map(([key]) => key)),
    ...aliased(PREFIX.outcome, 'calls', 'outcome', OUTCOMES),
  ].join('\n  ')} }`;
};

export type Counts = Record<Side | 'outcome', Record<string, number>>;

export const countsFromData = (data: Record<string, { totalCount: number } | undefined>): Counts => {
  const counts: Counts = { buyer: {}, seller: {}, outcome: {} };
  const sideOf = Object.fromEntries(Object.entries(PREFIX).map(([side, prefix]) => [prefix, side])) as Record<string, keyof Counts>;
  for (const [alias, result] of Object.entries(data)) {
    const split = alias.indexOf('_');
    const side = sideOf[alias.slice(0, split)];
    if (side && result) counts[side][alias.slice(split + 1)] = result.totalCount;
  }
  return counts;
};

export const funnelRates = (buyerStages: readonly StageRow[], sellerStages: readonly StageRow[], counts: Counts): FunnelRates => ({
  buyer: stepRates(buyerStages, counts.buyer),
  seller: stepRates(sellerStages, counts.seller),
  buyerTotal: endToEndRate(buyerStages, counts.buyer),
  sellerTotal: endToEndRate(sellerStages, counts.seller),
  close: closeRate(counts.outcome),
});
