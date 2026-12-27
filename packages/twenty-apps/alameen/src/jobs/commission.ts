import { type Amount, egpMoney, FOREIGN } from 'src/jobs/api';
import { type Collection, type DealInput, type DealMoney, type PaymentRow, type Side, type SideMoney } from 'src/jobs/deal-money';

const COMMISSION_OF = { buyer: 'BUYER_COMMISSION', seller: 'SELLER_COMMISSION' } as const;
export const COMMISSION_PURPOSES = Object.values(COMMISSION_OF);
export type ReceiptChange = { id: string; at: string; before: number; after: number };
export type CommissionPayment = {
  id: string;
  purpose: (typeof COMMISSION_PURPOSES)[number] | 'DEPOSIT';
  amount: number;
  paidAt: string;
  updatedAt: string;
  history: ReceiptChange[] | null;
  conflictingHistory?: ReceiptChange[];
};
export type CommissionSide = SideMoney & {
  percent: number;
  agreed: number | null;
  personName?: string;
  source?: 'agreed' | 'percent' | 'unknown';
};
export type CommissionDeal = {
  uncertain?: boolean;
  id: string;
  name: string;
  updatedAt: string;
  soldPrice: number | null;
  buyer: CommissionSide;
  seller: CommissionSide;
  payments: CommissionPayment[];
};
export type CommissionResponse = { deals: CommissionDeal[] | null; error?: 'invalid' | 'conflict' | 'retry' | 'forbidden' };
export type CommissionRequest =
  | { action?: 'read' }
  | { action: 'terms'; dealId: string; updatedAt: string; side: Side; percent: number; agreed: number | null }
  | { action: 'add'; dealId: string; id: string; purpose: CommissionPayment['purpose']; amount: number; paidAt: string }
  | { action: 'correct' | 'reverse'; dealId: string; id: string; paymentId: string; updatedAt: string; amount: number };

const validMoney = (value: unknown): value is number => {
  if (typeof value !== 'number') return false;
  const micros = Math.round(value * 1_000_000);
  return Number.isSafeInteger(micros) && micros / 1_000_000 === value;
};

export const receiptChanges = (raw: string | null, through = Date.now()): ReceiptChange[] | null => {
  if (!raw) return [];
  let entries: unknown;
  try {
    entries = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(entries)) return null;
  const ids = new Set<string>();
  const history: ReceiptChange[] = [];
  let previous = -Infinity;
  for (const entry of entries) {
    if (!entry || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id) ||
      typeof entry.at !== 'string' || !validMoney(entry.before) || entry.before <= 0 ||
      !validMoney(entry.after) || entry.after < 0 || (history.length && history[history.length - 1].after !== entry.before)) return null;
    const time = Date.parse(entry.at);
    if (!Number.isFinite(time) || time < previous || time > through) return null;
    previous = time;
    ids.add(entry.id);
    history.push({ id: entry.id, at: entry.at, before: entry.before, after: entry.after });
  }
  return history;
};

type ReceiptEvidence = { history: ReceiptChange[] } | { history: null; conflictingHistory?: ReceiptChange[] };

export const receiptEvidence = (value: Amount, raw?: string | null, through = Date.now()): ReceiptEvidence => {
  const history = receiptChanges(raw ?? null, through);
  if (!history) return { history: null };
  if (history.length && history[history.length - 1].after !== value) return { history: null, conflictingHistory: history };
  if (typeof value === 'number' && (!validMoney(value) || value < 0)) return { history: null };
  return { history };
};

export const confirmedPayoutIds = (deals: readonly { id: string; partnerTermsHistory?: string | null }[]) => {
  const ids = new Map<string, string>();
  for (const { id: dealId, partnerTermsHistory } of deals) {
    if (!partnerTermsHistory) continue;
    try {
      const id = JSON.parse(partnerTermsHistory)?.confirmation?.id;
      if (typeof id === 'string' && id) ids.set(id, dealId);
    } catch {
      continue;
    }
  }
  return ids;
};

export const datedReceipt = ({ dealId, purpose, amount, paidAt, receiptHistory }: PaymentRow) => {
  if (!dealId || (purpose !== COMMISSION_OF.buyer && purpose !== COMMISSION_OF.seller)) {
    return { paidAt, amount: 0 };
  }
  if (receiptEvidence(amount, receiptHistory).history === null) return { paidAt, amount: 0, uncertain: true };
  return { paidAt, amount: typeof amount === 'number' ? amount : 0 };
};

export const grossReceipt = (payment: PaymentRow) => datedReceipt(payment).amount;

export const commissionTotals = ({ buyer, seller }: Pick<DealMoney, 'buyer' | 'seller'>) => {
  const uncertain = buyer.uncertain || seller.uncertain;
  const known = (buyer.uncollected ?? 0) + (seller.uncollected ?? 0);
  const incomplete = buyer.uncollected === null || seller.uncollected === null;
  return {
    expected: buyer.expected === null || seller.expected === null ? null : buyer.expected + seller.expected,
    collected: buyer.collected + seller.collected,
    outstanding: incomplete && !known ? null : known,
    ...(uncertain && { uncertain: true }),
  };
};

const pounds = (value: number) => Math.round(value);

type CommissionInput = Pick<DealInput, 'stage' | 'soldPrice' | 'terms'>;

const cairoDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' });

export const isFuturePayment = (paidAt: string) => {
  const time = Date.parse(paidAt);
  return Number.isFinite(time) && cairoDate.format(time) > cairoDate.format(Date.now());
};

const sideMoney = (deal: CommissionInput, side: Side, payments: readonly PaymentRow[]): SideMoney => {
  const { percent, agreed } = deal.terms[side];
  const counted = payments.filter((p) => p.purpose === COMMISSION_OF[side]);
  const receipts = counted.map(datedReceipt);
  const uncertain = receipts.some((receipt) => receipt.uncertain);
  const collected = pounds(receipts.reduce((sum, receipt) => sum + receipt.amount, 0));
  const { soldPrice } = deal;
  const due: Amount =
    deal.stage === 'FELL_THROUGH' ? 0
    : agreed !== null ? agreed
    : percent === 0 ? 0
    : typeof soldPrice === 'number' ? (soldPrice * percent) / 100
    : soldPrice;
  const foreign = due === FOREIGN || counted.some((p) => p.amount === FOREIGN);
  const expected = !foreign && typeof due === 'number' ? pounds(due) : null;
  const uncollected = uncertain || expected === null ? null : Math.max(expected - collected, 0);

  const status: Collection = foreign
    ? 'OTHER_CURRENCY'
    : uncertain || expected === null
      ? 'UNPRICED'
      : collected > expected
        ? 'OVERPAID'
        : expected === 0
          ? 'NOT_DUE'
          : collected === 0
            ? 'UNPAID'
            : collected < expected
              ? 'PARTIAL'
              : 'PAID';
  return { expected, collected, uncollected, status, ...(uncertain && { uncertain: true }) };
};

const WORST_FIRST: readonly Collection[] = ['OTHER_CURRENCY', 'OVERPAID', 'UNPRICED', 'UNPAID', 'PARTIAL', 'PAID', 'NOT_DUE'];
const PAID_SOME = new Set<Collection>(['PARTIAL', 'PAID']);
const dealStatus = (a: Collection, b: Collection): Collection => {
  if ((a === 'UNPAID' && PAID_SOME.has(b)) || (b === 'UNPAID' && PAID_SOME.has(a))) return 'PARTIAL';
  return WORST_FIRST.find((status) => status === a || status === b)!;
};

export const commissionMoney = (deal: CommissionInput, payments: readonly PaymentRow[]) => {
  const received = payments.filter((p) => !isFuturePayment(p.paidAt));
  const buyer = sideMoney(deal, 'buyer', received);
  const seller = sideMoney(deal, 'seller', received);

  const deposits = received.filter(
    (p): p is PaymentRow & { amount: number } => p.purpose === 'DEPOSIT' && typeof p.amount === 'number' && p.amount > 0 &&
      receiptEvidence(p.amount, p.receiptHistory).history?.length === 0,
  );
  const depositDates = deposits.map((p) => Date.parse(p.paidAt)).filter(Number.isFinite);
  const depositAt = depositDates.length ? new Date(Math.min(...depositDates)).toISOString() : null;

  return {
    buyer,
    seller,
    uncollected: commissionTotals({ buyer, seller }).outstanding,
    status: dealStatus(buyer.status, seller.status),
    depositAmount: deposits.length ? pounds(deposits.reduce((sum, p) => sum + p.amount, 0)) : null,
    depositAt,
  };
};

export const commissionFields = (m: ReturnType<typeof commissionMoney>) => ({
  buyerExpected: egpMoney(m.buyer.expected),
  buyerCollected: egpMoney(m.buyer.collected),
  buyerUncollected: egpMoney(m.buyer.uncollected),
  buyerCollection: m.buyer.status,
  sellerExpected: egpMoney(m.seller.expected),
  sellerCollected: egpMoney(m.seller.collected),
  sellerUncollected: egpMoney(m.seller.uncollected),
  sellerCollection: m.seller.status,
  commissionUncollected: egpMoney(m.uncollected),
  commissionCollection: m.status,
  depositAmount: egpMoney(m.depositAmount),
  depositAt: m.depositAt,
});
