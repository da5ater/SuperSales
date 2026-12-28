import type { Channel } from 'src/marketing/release-contract';
import type { Period, Results } from 'src/marketing/results-contract';

export type ShootCut = {
  version: string; cutId: string; channel: Channel; account: string;
  views: number | null; qualified: number; held: number; closed: number; inferred: boolean;
};
export type ShootTest = Period & {
  minimum: number; audience: string; channel: Channel; account: string; format: string;
};
export type AudienceEvidence = {
  matched: boolean; controlVersion: string; variantVersion: string; source: string;
  controlEligible: number; variantEligible: number;
};

export type Replay = {
  verdict: 'improve' | 'stop' | 'inconclusive'; reason: string;
  control?: ShootCut; variant?: ShootCut; controlEligible?: number; variantEligible?: number; controlRate?: number; variantRate?: number;
};
export type ShootListing = {
  listingId: string; name: string; updatedAt: string; price: number | null; available: boolean;
  ageDays: number | null; demand: number | null; questions: number | null; priceQuestions: number | null;
  campaignId: string | null; results: Results | null;
};

export type ShootInputs = {
  goal: { gap: number | null; mode: 'cash' | 'deals'; marketing: number | null; shoots: number | null; required?: { deals: number; held: number; qualified: number; releases: number }; heldRate?: number };
  candidates: ShootListing[];
};

export type Proposal = Omit<ShootListing, 'results'> & {
  id: string; focus: 'held' | 'qualified' | 'collect'; uncertain: boolean;
  bestLabel?: string; best?: ShootCut; other?: ShootCut; startsOn?: string; endsOn?: string;
};
type Choice = { reason: string; id: string };
export type Launch = Choice & {
  action: 'accept'; method: 'reuse' | 'recut'; assigneeId: string; hook: string; test: ShootTest;
};
type Skip = Choice & { action: 'dismiss' | 'retire' };
export type Experiment = Launch & {
  name: string; listingId: string; sourceId: string | null; sourceCut?: ShootCut; cardId: string; price: number;
  history: { at: string; outcome: Replay; evidence?: AudienceEvidence; next: string }[];
};
export type ShootRequest = { action: 'suggest' } | (Launch & { expected?: { listingId: string; price: number | null } }) | Skip
  | { action: 'replay' | 'record'; id: string; evidence?: AudienceEvidence; next?: string; reviewed?: string; revision: number };
export type ShootBoard = { goal: ShootInputs['goal']; proposals: Proposal[]; pending: Experiment[]; experiments: Experiment[] };
export type ShootReply =
  | { ok: false; reason: 'forbidden' | 'conflict' | 'invalid' | 'failed'; stale?: 'price' | 'unavailable' }
  | { ok: true; board: ShootBoard; reviewed?: string; outcome?: Replay; versions?: { version: string; label: string }[] };
