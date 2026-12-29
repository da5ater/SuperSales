import { knownType } from 'src/fields/type-facts';
import { egpAmount, type Money } from 'src/jobs/api';
import { UNCONFIRM_DAYS } from 'src/jobs/freshness';
import { type Comparisons } from 'src/pricing/comparisons';
import { type Contract, type Sources } from 'src/pricing/read';
import { type Reference } from 'src/pricing/reference';

const price = (money: Money) => {
  const amount = egpAmount(money);
  return amount !== null && Number.isFinite(amount) && amount > 0 ? amount : null;
};

const contractEvidence = ({ listing, home, deals }: Sources): {
  signed: Contract | null;
  signedIssue: 'restricted' | 'missing' | 'conflict' | 'price' | null;
} => {
  if (!deals) return { signed: null, signedIssue: 'restricted' };
  const contracts = deals.filter((deal) => deal.stage === 'CONTRACT_SIGNED');
  if (!contracts.length) return { signed: null, signedIssue: 'missing' };
  const [signed] = contracts;
  if (contracts.length !== 1 || !home || listing.propertyId !== home.id ||
    signed.listingId !== listing.id || signed.propertyId !== home.id) {
    return { signed: null, signedIssue: 'conflict' };
  }
  if (price(signed.soldPrice) === null) return { signed: null, signedIssue: 'price' };
  return { signed, signedIssue: null };
};

const beforeQuoting = ({ listing, home, deals }: Sources, ask: number | null, now: number):
  'access' | 'status' | 'property' | 'price' | 'confirmation' | 'conflict' | null => {
  if (listing.status !== 'AVAILABLE') return 'status';
  if (!home || home.id !== listing.propertyId || !knownType(home.propertyType)) return 'property';
  if (ask === null) return 'price';
  const age = now - Date.parse(listing.lastConfirmedAt ?? '');
  if (!Number.isFinite(age) || age < 0 || age >= UNCONFIRM_DAYS * 86_400_000) return 'confirmation';
  if (!deals) return 'access';
  if (deals.some((deal) => deal.stage === 'CONTRACT_SIGNED' || deal.stage === 'CLOSED')) return 'conflict';
  return null;
};

export const callBrief = (data: Sources, reference?: Reference | null, comparisons?: Comparisons | null, now = Date.now()) => {
  const ask = price(data.listing.askingPrice);
  const { signed, signedIssue } = contractEvidence(data);
  const amount = signed && price(signed.soldPrice);
  const sale = data.listing.dealType === 'SALE';
  const total = sale ? reference?.total : null;
  return {
    ask,
    check: beforeQuoting(data, ask, now),
    signed,
    signedIssue,
    signedDelta: ask !== null && amount !== null ? ask - amount : null,
    areaDelta: ask !== null && total && Number.isFinite(total) && total > 0 ? ask - total : null,
    valuation: sale && comparisons && !comparisons.unavailable && !comparisons.restricted ? comparisons.valuation : null,
  };
};
