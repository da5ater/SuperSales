import { egpAmount } from 'src/jobs/api';
import { WINDOW_DAYS } from 'src/jobs/market';
import { type Group } from 'src/pricing/comparisons';

export const evidenceWeight = (precision: string, source: string, days: number) => {
  const locations: Record<string, number> = { PROPERTY: 1, STREET: 0.8, AREA: 0.6, RING: 0.2 };
  const sources: Record<string, number> = { CLOSED: 1, OWNER: 0.7, OTHER_OFFICE: 0.5 };
  if (!Number.isFinite(days) || days < 0 || days > WINDOW_DAYS) return 0;
  return (locations[precision] ?? 0) * (sources[source] ?? 0) * 2 ** (-days / 90);
};

type Point = { rate: number; weight: number };

export const interval = (points: readonly Point[], size: number) => {
  const ordered = points.filter(({ rate, weight }) => Number.isFinite(rate) && rate > 0 && Number.isFinite(weight) && weight > 0)
    .sort((a, b) => a.rate - b.rate);
  const total = ordered.reduce((sum, p) => sum + p.weight, 0);
  const squares = ordered.reduce((sum, p) => sum + p.weight ** 2, 0);
  // Kish effective sample size. Equal weights at a threshold can differ by a floating point ulp.
  const effective = squares ? Math.min(ordered.length, Number((total ** 2 / squares).toPrecision(12))) : 0;
  const quantile = (fraction: number) => {
    let cumulative = 0;
    for (const point of ordered) {
      cumulative += point.weight;
      if (cumulative >= total * fraction - Number.EPSILON * total * ordered.length) return point.rate;
    }
    return ordered[ordered.length - 1].rate;
  };
  if (effective < 3 || !Number.isFinite(size) || size <= 0) return { effective, confidence: 'insufficient', range: null } as const;
  const rates = [quantile(0.25), quantile(0.5), quantile(0.75)];
  const [low, middle, high] = rates.map((rate) => Math.round(rate * size));
  return { effective, confidence: effective < 5 ? 'low' : effective < 15 ? 'medium' : 'high', range: { low, middle, high, rates } } as const;
};

export const difference = (ask: number | null, low: number, high: number) =>
  ask && ask > 0 && Number.isFinite(ask) ? ask - Math.min(high, Math.max(low, ask)) : null;

export const saleEvidence = (groups: Group[], size: number, now: number) => {
  const points = groups.flatMap(({ home, rows }) => {
    if (!home?.sizeM2) return [];
    const sales = rows.flatMap(({ record, exclusion }) => {
      if (exclusion || record.kind !== 'deal' || record.item.stage !== 'CLOSED') return [];
      const { id, soldPrice, agreedAt } = record.item;
      const time = Date.parse(agreedAt ?? '');
      const weight = evidenceWeight('PROPERTY', 'CLOSED', (now - time) / 86_400_000);
      const price = egpAmount(soldPrice);
      return weight && price && price > 0 ? [{ id, time, weight, rate: price / home.sizeM2! }] : [];
    });
    const latest = sales.sort((a, b) => b.time - a.time || a.id.localeCompare(b.id))[0];
    return latest ? [latest] : [];
  });
  const { effective, confidence, range } = interval(points, size);
  return { points, effective, confidence, range: confidence === 'low' ? null : range };
};

export type SaleEvidence = ReturnType<typeof saleEvidence>;
