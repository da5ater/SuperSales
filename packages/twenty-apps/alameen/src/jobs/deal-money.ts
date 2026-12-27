import { commissionMoney, commissionTotals } from 'src/jobs/commission';
import { type Amount, FOREIGN } from 'src/jobs/match';
import { type PartnerHistory, type PartnerTerms } from 'src/jobs/partner-terms';

// A Deal's money as pure functions. The deal-money job reads every live deal and live payment, calls
// planDealMoney and writes only the deals whose stored values differ, so a second run writes nothing.

export type Stage = 'AGREED' | 'CONTRACT_SIGNED' | 'CLOSED' | 'FELL_THROUGH';
export type DealType = 'SALE' | 'RENT';
export type Side = 'buyer' | 'seller';
// What a payment is for. One field, so "a deposit from a side" or "commission from nobody" cannot be stored;
// a payment with no purpose yet counts nowhere until someone sets it.
export type Purpose = 'BUYER_COMMISSION' | 'SELLER_COMMISSION' | 'DEPOSIT' | 'PARTNER_PAYOUT';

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

export type PaymentRow = { id?: string; receiptHistory?: string | null; dealId: string | null; purpose: Purpose | null; amount: Amount; paidAt: string };
export type Terms = { percent: number; agreed: Amount };
export type DealInput = {
  id: string;
  stage: Stage;
  dealType: DealType;
  soldPrice: Amount;
  terms: Record<Side, Terms>;
  partner: (Pick<PartnerTerms, 'percent' | 'fill'> & { history?: PartnerHistory | null }) | null;
  realtorSharePercent: number | null;
  realtorDefaultPercent: number | null;
  agreedAt: string;
  listedAt: string | null;
  sizeM2: number | null;
};

export type SideMoney = { uncertain?: boolean; expected: number | null; collected: number; uncollected: number | null; status: Collection };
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
  partnerPaid: number | null;
  partnerOwed: number | null;
  realtorShare: number | null;
  fill: PartnerTerms['fill'] & { realtorSharePercent?: number };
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
  partnerPaid: Amount;
  partnerOwed: Amount;
  realtorShare: Amount;
};

// Money is stored to the pound and months to a tenth, so a value read back compares equal.
const pounds = (value: number) => Math.round(value);
const tenths = (value: number) => Math.round(value * 10) / 10;
const iso = (value: string | null) => (value === null ? null : new Date(value).toISOString());
const MONTH_MS = 30.44 * 86_400_000;

export const partnerMoney = (
  total: number | null,
  hasPartnerOffice: boolean,
  partnerPercent: number | null,
  realtorPercent: number | null,
  payments: readonly Pick<PaymentRow, 'purpose' | 'amount'>[],
) => {
  const partnerShare = total !== null && hasPartnerOffice && partnerPercent !== null ? pounds((total * partnerPercent) / 100) : null;
  const remainder = total === null || (hasPartnerOffice && partnerShare === null) ? null : total - (partnerShare ?? 0);
  const realtorShare = remainder !== null && realtorPercent !== null ? pounds((remainder * realtorPercent) / 100) : null;
  let paid = 0;
  let unknown = false;
  for (const payment of payments) {
    if (payment.purpose !== 'PARTNER_PAYOUT') continue;
    if (payment.amount === FOREIGN || payment.amount === null) unknown = true;
    if (typeof payment.amount === 'number' && payment.amount > 0) paid += payment.amount;
  }
  const partnerPaid = paid > 0 ? pounds(paid) : null;
  const partnerOwed = partnerShare === null || unknown ? null : Math.max(partnerShare - (partnerPaid ?? 0), 0);
  return { partnerShare, partnerPaid, partnerOwed, realtorShare };
};

export const reconcilePartnerPayout = (confirmed: PartnerHistory['confirmation'], payments: readonly PaymentRow[]) => {
  const recorded = confirmed && payments.find((payment) => payment.id === confirmed.id);
  const disputedPayout = confirmed && (!recorded || recorded.purpose !== 'PARTNER_PAYOUT' ||
    recorded.amount !== confirmed.amount || Date.parse(recorded.paidAt) !== Date.parse(confirmed.paidAt))
    ? { amount: confirmed.amount, paidAt: confirmed.paidAt } : null;
  const entries = disputedPayout ? payments.filter((p) => p.id !== confirmed?.id) : payments;
  return { recorded, disputedPayout, entries };
};

export const dealMoney = (deal: DealInput, payments: readonly PaymentRow[]): DealMoney => {
  const { disputedPayout, entries } = reconcilePartnerPayout(deal.partner?.history?.confirmation, payments);
  const commission = commissionMoney(deal, entries);
  const fill: DealMoney['fill'] = { ...deal.partner?.fill };
  if (deal.realtorSharePercent === null && deal.realtorDefaultPercent !== null) fill.realtorSharePercent = deal.realtorDefaultPercent;
  const realtorPercent = deal.realtorSharePercent ?? deal.realtorDefaultPercent;
  const { expected: total } = commissionTotals(commission);
  const months = deal.listedAt === null ? null : (Date.parse(deal.agreedAt) - Date.parse(deal.listedAt)) / MONTH_MS;

  return {
    ...commission,
    pricePerM2:
      deal.dealType === 'SALE' && typeof deal.soldPrice === 'number' && deal.soldPrice > 0 && deal.sizeM2 && deal.sizeM2 > 0
        ? pounds(deal.soldPrice / deal.sizeM2)
        : null,
    monthsToSell: months === null || months < 0 ? null : tenths(months),
    ...partnerMoney(total, deal.partner !== null, deal.partner?.percent ?? null, realtorPercent, entries),
    ...(disputedPayout ? { partnerPaid: null, partnerOwed: null } : {}),
    fill,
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
      m.partnerPaid,
      m.partnerOwed,
      m.realtorShare,
    ]);
  return flat(stored) === flat(next) && Object.keys(next.fill).length === 0;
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
  const payoutDeals = new Map<string, string>();
  for (const deal of deals) {
    const confirmation = deal.partner?.history?.confirmation;
    if (confirmation) payoutDeals.set(confirmation.id, deal.id);
  }
  const skipped: Skipped = { noPurpose: 0, notPositive: 0, foreign: 0, noDeal: 0 };

  for (const p of payments) {
    const confirmedDeal = p.id && payoutDeals.get(p.id);
    if (confirmedDeal && confirmedDeal !== p.dealId) continue;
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

// A listing shared with an office (#73), as the job reads it.
export type ShareRow = {
  id: string;
  name: string | null;
  listingId: string | null;
  officeId: string | null;
  sharePercent: number | null;
  sharedAt: string;
  listingName: string | null;
  officeName: string | null;
};

// A share made with New is saved empty and linked afterwards (a trap in the project notes), so it is named on a
// later run, once both its office and listing have names. A name someone typed is kept.
export const shareNames = (shares: readonly ShareRow[]): { id: string; value: string }[] =>
  shares.flatMap((share) =>
    share.name || !share.officeName || !share.listingName ? [] : [{ id: share.id, value: `${share.officeName} ← ${share.listingName}` }],
  );
