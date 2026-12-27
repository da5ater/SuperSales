import { asciiDigits } from 'src/jobs/phone';

export type PartnerAgreement = { id: string; sharedAt: string; percent: number };
type Reply = { id: string; text: string; at: string };
type Candidate = { replyId: string; amount: number; paidAt: string };
export type PartnerRow = {
  dealId: string;
  name: string;
  updatedAt: string;
  agreedAt: string;
  listingName: string;
  officeName: string;
  prospective: PartnerAgreement | null;
  eligible: PartnerAgreement | null;
  copied: PartnerAgreement | null;
  overrides: { from: number; to: number; at: string; reason: string }[];
  percent: number | null;
  expected: number | null;
  received: number;
  uncertain?: boolean;
  share: number | null;
  paid: number | null;
  owed: number | null;
  internal: number | null;
  payouts: { id: string; amount: number | null; paidAt: string }[];
  issue: 'missing' | 'ambiguous' | 'invalid' | null;
  disputedPayout: { amount: number; paidAt: string } | null;
  pending: boolean;
  drafted: boolean;
  replies: Reply[];
  candidate: Candidate | null;
  conflict: boolean;
  canEdit: boolean;
};

export type PartnerResponse = { rows: PartnerRow[] | null; error?: 'invalid' | 'forbidden' | 'conflict' };
export type PartnerRequest = { action: 'read' } | ({ dealId: string; updatedAt: string } & (
  | { action: 'override'; percent: number; reason: string }
  | { action: 'draft' }
  | { action: 'reply'; text: string }
  | { action: 'confirm'; replyId: string }
));

export const cairoDay = (at: string) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

export const settlementEvidence = (replies: Reply[], agreedAt: string, today: string) => {
  const answers = new Map<string, Candidate>();
  let disputed = false;
  for (const reply of replies) {
    const text = asciiDigits(reply.text.trim());
    const match = /^EGP ([1-9]\d{0,9}) (\d{4}-\d\d-\d\d)$/i.exec(text);
    if (!match) {
      if (!/^EGP [1-9]\d* [\d/-]+$/i.test(text) && !/^(maybe|unsure|not sure|مش متأكد|يمكن|مش فاكر)[.؟?]?$/i.test(text)) disputed = true;
      continue;
    }
    const [, value, date] = match;
    const amount = Number(value);
    const paidAt = date + 'T12:00:00.000Z';
    if (!Number.isSafeInteger(amount * 1_000_000) || !Number.isFinite(Date.parse(paidAt)) ||
      new Date(paidAt).toISOString() !== paidAt || date < cairoDay(agreedAt) || date > cairoDay(today)) continue;
    answers.set(amount + '/' + date, { replyId: reply.id, amount, paidAt });
  }
  const conflict = answers.size > 1 || (disputed && answers.size > 0);
  return { conflict, candidate: conflict ? null : [...answers.values()][0] ?? null };
};
