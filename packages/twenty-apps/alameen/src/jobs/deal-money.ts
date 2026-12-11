import { type Amount, FOREIGN } from 'src/jobs/match';

// A Deal's money as pure functions. The deal-money job reads every live deal and live payment, calls
// planDealMoney and writes only the deals whose stored values differ, so a second run writes nothing.

export type Stage = 'AGREED' | 'CONTRACT_SIGNED' | 'CLOSED' | 'FELL_THROUGH';
export type DealType = 'SALE' | 'RENT';
export type Side = 'buyer' | 'seller';
// What a payment is for. One field, so "a deposit from a side" or "commission from nobody" cannot be stored;
// a payment with no purpose yet counts nowhere until someone sets it.
export type Purpose = 'BUYER_COMMISSION' | 'SELLER_COMMISSION' | 'DEPOSIT';

// One list for the three collection selects on the Deal: [key, Arabic label, color], in display order.
export const COLLECTIONS = [
  ['UNPRICED', 'مستني السعر', 'gray'],
  ['NOT_DUE', 'مش واخدين منه', 'gray'],
  ['UNPAID', 'مدفعش', 'red'],
  ['PARTIAL', 'دفع جزء', 'orange'],
  ['PAID', 'دفع كله', 'green'],
  ['OVERPAID', 'دفع زيادة', 'purple'],
  ['OTHER_CURRENCY', 'بعملة تانية', 'red'],
] as const;
export type Collection = (typeof COLLECTIONS)[number][0];

const COMMISSION_OF: Record<Side, Purpose> = { buyer: 'BUYER_COMMISSION', seller: 'SELLER_COMMISSION' };

export type PaymentRow = { dealId: string | null; purpose: Purpose | null; amount: Amount; paidAt: string };
export type Terms = { percent: number; agreed: Amount };
export type DealInput = {
  id: string;
  stage: Stage;
  dealType: DealType;
  soldPrice: Amount;
  terms: Record<Side, Terms>;
  partnerSharePercent: number | null;
  hasPartnerOffice: boolean;
  realtorSharePercent: number | null;
  agreedAt: string;
  listedAt: string | null;
  sizeM2: number | null;
};

export type SideMoney = { expected: number | null; collected: number; uncollected: number | null; status: Collection };
export type DealMoney = {
  buyer: SideMoney;
  seller: SideMoney;
  uncollected: number | null;
  status: Collection;
  depositAmount: number | null;
  depositAt: string | null;
  pricePerM2: number | null;
  monthsToSell: number | null;
  partnerShare: number | null;
  realtorShare: number | null;
};
// What a deal holds now. Money read with amount(), so a derived field someone set in another currency
// reads FOREIGN and differs from anything the job computes: the next run puts it back in EGP.
export type StoredMoney = {
  buyer: { expected: Amount; collected: Amount; uncollected: Amount; status: Collection };
  seller: { expected: Amount; collected: Amount; uncollected: Amount; status: Collection };
  uncollected: Amount;
  status: Collection;
  depositAmount: Amount;
  depositAt: string | null;
  pricePerM2: Amount;
  monthsToSell: number | null;
  partnerShare: Amount;
  realtorShare: Amount;
};

// Money is stored to the pound and months to a tenth, so a value read back compares equal.
const pounds = (value: number) => Math.round(value);
const tenths = (value: number) => Math.round(value * 10) / 10;
const iso = (value: string | null) => (value === null ? null : new Date(value).toISOString());
const MONTH_MS = 30.44 * 86_400_000;

const sideMoney = (deal: DealInput, side: Side, payments: readonly PaymentRow[]): SideMoney => {
  const { percent, agreed } = deal.terms[side];
  const counted = payments.filter((p) => p.purpose === COMMISSION_OF[side]);
  const collected = pounds(counted.reduce((sum, p) => (typeof p.amount === 'number' && p.amount > 0 ? sum + p.amount : sum), 0));
  const { soldPrice } = deal;
  // Agreed amount beats percent; percent 0 with no agreed amount is "we take nothing from this side".
  const due: Amount =
    deal.stage === 'FELL_THROUGH' ? 0
    : agreed !== null ? agreed
    : percent === 0 ? 0
    : typeof soldPrice === 'number' ? (soldPrice * percent) / 100
    : soldPrice;
  const foreign = due === FOREIGN || counted.some((p) => p.amount === FOREIGN);
  const expected = foreign || due === null ? null : pounds(due as number);
  const uncollected = expected === null ? null : Math.max(expected - collected, 0);

  const status: Collection = foreign
    ? 'OTHER_CURRENCY'
    : expected === null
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
  return { expected, collected, uncollected, status };
};

// The deal reads as its worst side, except that an unpaid side next to one that paid something reads as partly
// paid: money came in on the deal, so collecting more never makes it read worse.
const WORST_FIRST: readonly Collection[] = ['OTHER_CURRENCY', 'OVERPAID', 'UNPRICED', 'UNPAID', 'PARTIAL', 'PAID', 'NOT_DUE'];
const PAID_SOME = new Set<Collection>(['PARTIAL', 'PAID']);
const dealStatus = (a: Collection, b: Collection): Collection => {
  if ((a === 'UNPAID' && PAID_SOME.has(b)) || (b === 'UNPAID' && PAID_SOME.has(a))) return 'PARTIAL';
  return WORST_FIRST.find((status) => status === a || status === b)!;
};

// `payments` are this deal's live payments.
export const dealMoney = (deal: DealInput, payments: readonly PaymentRow[]): DealMoney => {
  const buyer = sideMoney(deal, 'buyer', payments);
  const seller = sideMoney(deal, 'seller', payments);
  const sides = [buyer.uncollected, seller.uncollected].filter((v): v is number => v !== null);

  const deposits = payments.filter((p) => p.purpose === 'DEPOSIT' && typeof p.amount === 'number' && p.amount > 0);
  const depositAt = deposits.length ? new Date(Math.min(...deposits.map((p) => Date.parse(p.paidAt)))).toISOString() : null;

  const total = buyer.expected === null || seller.expected === null ? null : buyer.expected + seller.expected;
  // A partner share without a partner office is ignored. The realtor's share is of what stays with us
  // after the partner's (a decision for Mohamed, README "Deals and viewings").
  const partnerShare = total !== null && deal.hasPartnerOffice && deal.partnerSharePercent ? pounds((total * deal.partnerSharePercent) / 100) : null;
  const realtorShare = total !== null && deal.realtorSharePercent ? pounds(((total - (partnerShare ?? 0)) * deal.realtorSharePercent) / 100) : null;

  const months = deal.listedAt === null ? null : (Date.parse(deal.agreedAt) - Date.parse(deal.listedAt)) / MONTH_MS;

  return {
    buyer,
    seller,
    uncollected: sides.length ? sides.reduce((a, b) => a + b, 0) : null,
    status: dealStatus(buyer.status, seller.status),
    depositAmount: deposits.length ? pounds(deposits.reduce((sum, p) => sum + (p.amount as number), 0)) : null,
    depositAt,
    pricePerM2:
      deal.dealType === 'SALE' && typeof deal.soldPrice === 'number' && deal.soldPrice > 0 && deal.sizeM2 && deal.sizeM2 > 0
        ? pounds(deal.soldPrice / deal.sizeM2)
        : null,
    monthsToSell: months === null || months < 0 ? null : tenths(months),
    partnerShare,
    realtorShare,
  };
};

const sameMoney = (stored: StoredMoney, next: DealMoney) => {
  const flat = (m: StoredMoney | DealMoney) =>
    JSON.stringify([
      ...[m.buyer, m.seller].flatMap((s) => [s.expected, s.collected, s.uncollected, s.status]),
      m.uncollected,
      m.status,
      m.depositAmount,
      iso(m.depositAt),
      m.pricePerM2,
      m.monthsToSell,
      m.partnerShare,
      m.realtorShare,
    ]);
  return flat(stored) === flat(next);
};

export type Skipped = { noPurpose: number; notPositive: number; foreign: number; noDeal: number };

// Every live deal's money from its live payments; changes lists only deals whose stored values differ.
// A payment counts nowhere when it has no purpose, no live deal, an amount of 0 or less, or another
// currency, and is counted in `skipped` instead (a foreign commission also marks its side OTHER_CURRENCY).
export const planDealMoney = (
  deals: readonly (DealInput & { stored: StoredMoney })[],
  payments: readonly PaymentRow[],
): { changes: { id: string; value: DealMoney }[]; skipped: Skipped } => {
  const byDeal = new Map<string, PaymentRow[]>(deals.map((d) => [d.id, []]));
  const skipped: Skipped = { noPurpose: 0, notPositive: 0, foreign: 0, noDeal: 0 };

  for (const p of payments) {
    const list = p.dealId === null ? undefined : byDeal.get(p.dealId);
    if (!list) skipped.noDeal++;
    else if (p.purpose === null) skipped.noPurpose++;
    else if (p.amount === FOREIGN) skipped.foreign++;
    else if (p.amount === null || p.amount <= 0) skipped.notPositive++;
    if (list) list.push(p);
  }

  const changes = deals.flatMap((deal) => {
    const value = dealMoney(deal, byDeal.get(deal.id)!);
    return sameMoney(deal.stored, value) ? [] : [{ id: deal.id, value }];
  });
  return { changes, skipped };
};
