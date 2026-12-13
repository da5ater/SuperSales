import { defineLogicFunction } from 'twenty-sdk/define';

import { LOGIC_FUNCTION } from 'src/ids';
import { amount, createApi, egpMoney, type Money } from 'src/jobs/api';
import {
  agreedSplits,
  type Collection,
  type DealMoney,
  type DealType,
  planDealMoney,
  type Purpose,
  shareNames,
  splitKey,
  type Stage,
} from 'src/jobs/deal-money';

type SideFields<S extends string> = Record<`${S}Expected` | `${S}Collected` | `${S}Uncollected`, Money> & Record<`${S}Collection`, Collection>;
type DealRecord = SideFields<'buyer'> &
  SideFields<'seller'> & {
    id: string;
    stage: Stage;
    dealType: DealType;
    soldPrice: Money;
    buyerPercent: number;
    buyerAgreedAmount: Money;
    sellerPercent: number;
    sellerAgreedAmount: Money;
    partnerSharePercent: number | null;
    partnerOfficeId: string | null;
    listingId: string | null;
    realtorSharePercent: number | null;
    realtor: { realtorSharePercent: number | null } | null;
    agreedAt: string;
    property: { sizeM2: number | null } | null;
    listing: { listedAt: string } | null;
    commissionUncollected: Money;
    commissionCollection: Collection;
    depositAmount: Money;
    depositAt: string | null;
    pricePerM2: Money;
    monthsToSell: number | null;
    partnerShareAmount: Money;
    partnerPaidAmount: Money;
    partnerOwedAmount: Money;
    realtorShareAmount: Money;
  };

const MONEY = '{ amountMicros currencyCode }';
const sideFields = (side: string) => `${side}Percent ${side}AgreedAmount ${MONEY} ${side}Expected ${MONEY} ${side}Collected ${MONEY} ${side}Uncollected ${MONEY} ${side}Collection`;
const DEAL_FIELDS = `id stage dealType soldPrice ${MONEY} ${sideFields('buyer')} ${sideFields('seller')} partnerSharePercent partnerOfficeId listingId
  realtorSharePercent realtor { realtorSharePercent } agreedAt property { sizeM2 } listing { listedAt } commissionUncollected ${MONEY}
  commissionCollection depositAmount ${MONEY} depositAt pricePerM2 ${MONEY} monthsToSell partnerShareAmount ${MONEY}
  partnerPaidAmount ${MONEY} partnerOwedAmount ${MONEY} realtorShareAmount ${MONEY}`;
const SHARE_FIELDS = 'id name listingId officeId sharePercent sharedAt listing { name } office { name }';
type ShareRecord = {
  id: string;
  name: string | null;
  listingId: string | null;
  officeId: string | null;
  sharePercent: number;
  sharedAt: string;
  listing: { name: string | null } | null;
  office: { name: string | null } | null;
};

// The Deal fields a run writes: the derived ones, plus a partner or realtor percent only while it is empty
// (m.fill), so a person's edit of the terms is never touched.
const toFields = (m: DealMoney) => ({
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
  pricePerM2: egpMoney(m.pricePerM2),
  monthsToSell: m.monthsToSell,
  partnerShareAmount: egpMoney(m.partnerShare),
  partnerPaidAmount: egpMoney(m.partnerPaid),
  partnerOwedAmount: egpMoney(m.partnerOwed),
  realtorShareAmount: egpMoney(m.realtorShare),
  ...m.fill,
});

// Every 5 minutes: each live deal's expected, collected and uncollected commission per side, its deposit, price
// per m², months to sell and shares, from its live payments. A full pass, not a window: it cannot miss a
// payment trashed, restored, moved to another deal or switched to the other side, and deals are tens a year
// (1,000 deals with 3,000 payments measured in .claude/skills/verify/features/deals.md). Writes only deals
// whose values changed, so a second run writes nothing.
const handler = async () => {
  const started = Date.now();
  const api = createApi();
  // Default filters leave trashed rows out: a trashed payment stops counting, a trashed deal is not written.
  const [deals, payments, shareRecords] = await Promise.all([
    api.readAll<DealRecord>('deals', DEAL_FIELDS),
    api.readAll<{ dealId: string | null; purpose: Purpose | null; amount: Money; paidAt: string }>('dealPayments', `dealId purpose amount ${MONEY} paidAt`),
    api.readAll<ShareRecord>('listingShares', SHARE_FIELDS),
  ]);
  const shares = shareRecords.map((s) => ({
    id: s.id,
    name: s.name,
    listingId: s.listingId,
    officeId: s.officeId,
    sharePercent: s.sharePercent,
    sharedAt: s.sharedAt,
    listingName: s.listing?.name ?? null,
    officeName: s.office?.name ?? null,
  }));
  const splits = agreedSplits(shares);

  const side = (d: DealRecord, s: 'buyer' | 'seller') => ({
    expected: amount(d[`${s}Expected`]),
    collected: amount(d[`${s}Collected`]),
    uncollected: amount(d[`${s}Uncollected`]),
    status: d[`${s}Collection`],
  });
  const plan = planDealMoney(
    deals.map((d) => ({
      id: d.id,
      stage: d.stage,
      dealType: d.dealType,
      soldPrice: amount(d.soldPrice),
      terms: {
        buyer: { percent: d.buyerPercent, agreed: amount(d.buyerAgreedAmount) },
        seller: { percent: d.sellerPercent, agreed: amount(d.sellerAgreedAmount) },
      },
      partnerSharePercent: d.partnerSharePercent,
      hasPartnerOffice: d.partnerOfficeId !== null,
      realtorSharePercent: d.realtorSharePercent,
      agreedPartnerPercent: d.listingId && d.partnerOfficeId ? (splits.get(splitKey(d.listingId, d.partnerOfficeId)) ?? null) : null,
      realtorDefaultPercent: d.realtor?.realtorSharePercent ?? null,
      agreedAt: d.agreedAt,
      listedAt: d.listing?.listedAt ?? null,
      sizeM2: d.property?.sizeM2 ?? null,
      stored: {
        buyer: side(d, 'buyer'),
        seller: side(d, 'seller'),
        uncollected: amount(d.commissionUncollected),
        status: d.commissionCollection,
        depositAmount: amount(d.depositAmount),
        depositAt: d.depositAt,
        pricePerM2: amount(d.pricePerM2),
        monthsToSell: d.monthsToSell,
        partnerShare: amount(d.partnerShareAmount),
        partnerPaid: amount(d.partnerPaidAmount),
        partnerOwed: amount(d.partnerOwedAmount),
        realtorShare: amount(d.realtorShareAmount),
      },
    })),
    payments.map((p) => ({ dealId: p.dealId, purpose: p.purpose, amount: amount(p.amount), paidAt: p.paidAt })),
  );

  const written = await api.updateByValue('Deal', 'Deals', plan.changes, toFields);
  const namedShares = await api.updateByValue('ListingShare', 'ListingShares', shareNames(shares), (name) => ({ name }));
  const summary = {
    read: { deals: deals.length, payments: payments.length, shares: shares.length },
    written,
    namedShares,
    skippedPayments: plan.skipped,
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.dealMoney,
  name: 'deal-money',
  description: 'Every 5 minutes: the commission per side of every deal, expected vs collected, from its payments',
  timeoutSeconds: 120,
  handler,
  cronTriggerSettings: { pattern: '*/5 * * * *' },
});
