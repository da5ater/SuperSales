import type { ReleaseReceipt } from 'src/marketing/release-contract';

export type Period = { startsOn: string; endsOn: string };
export type Metrics = { source: string; views?: number; watchSeconds?: number; retention?: number; engagements?: number };
export type Observation = Period & { version: string; metrics: Metrics; updatedAt: string };
export type ResultsRequest = { campaignId: string } & Partial<Period> & (
  | { action: 'results' }
  | { action: 'metrics'; revision: number; version: string; metrics: Metrics | null }
);
export const steps = ['enquiries', 'replies', 'qualified', 'held', 'closed', 'commission'] as const;
export type Step = typeof steps[number];
export type Evidence = {
  id: string; at: string; entity: 'person' | 'opsEvent' | 'viewing' | 'deal' | 'dealPayment'; amount?: number; inferred?: boolean;
};
export type Path = {
  buyerId: string; name: string; conversationId: string; postId: string; version: string; credit: 'direct' | 'assisted';
  records: Record<Step, Evidence[]>;
};
export type Gap = { step: Step; id: string };
export type Cut = {
  cutId: string; subtitle?: string; posts: { receipt: ReleaseReceipt; observation?: Observation }[];
  paths: Path[]; gaps: Gap[];
};
export type Results = Period & {
  listingId: string; revision: number; updatedAt: string; immature: boolean; unknown: number; cuts: Cut[];
};
export type ResultsReply =
  | { ok: true; results: Results }
  | { ok: false; reason: 'forbidden' | 'invalid' | 'conflict' | 'failed' | 'unavailable' };

const distinct = (paths: Path[], step: Step) => {
  const seen = new Set<string>();
  return paths.flatMap((path) => path.records[step].flatMap((record) => {
    const key = ['held', 'closed', 'commission'].includes(step) ? record.id : path.buyerId;
    if (seen.has(key)) return [];
    seen.add(key);
    const direct = !record.inferred && (step === 'held' || path.credit === 'direct');
    return [{ path, record, direct }];
  }));
};

export const summarize = (paths: Path[], step: Step) => {
  const rows = distinct(paths, step);
  const denominator = distinct(paths, steps[Math.max(0, steps.indexOf(step) - 1)]);
  const amount = rows.reduce((sum, { record }) => sum + (record.amount ?? 0), 0);
  return { rows, denominator, value: step === 'commission' ? amount / 1e6 : rows.length };
};
