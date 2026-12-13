import { defineLogicFunction } from 'twenty-sdk/define';

import { deals } from 'src/command-center/modules/deals.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { amount, createApi, egpMoney, type Money } from 'src/jobs/api';
import { type Collection, type DealMoney, type DealType, planDealMoney, type Purpose, type Stage } from 'src/jobs/deal-money';
import { tracked } from 'src/running/track';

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
    realtorSharePercent: number | null;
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
    realtorShareAmount: Money;
  };

const MONEY = '{ amountMicros currencyCode }';
const sideFields = (side: string) => `${side}Percent ${side}AgreedAmount ${MONEY} ${side}Expected ${MONEY} ${side}Collected ${MONEY} ${side}Uncollected ${MONEY} ${side}Collection`;
const DEAL_FIELDS = `id stage dealType soldPrice ${MONEY} ${sideFields('buyer')} ${sideFields('seller')} partnerSharePercent partnerOfficeId
  realtorSharePercent agreedAt property { sizeM2 } listing { listedAt } commissionUncollected ${MONEY} commissionCollection
  depositAmount ${MONEY} depositAt pricePerM2 ${MONEY} monthsToSell partnerShareAmount ${MONEY} realtorShareAmount ${MONEY}`;

// The Deal fields a run writes: only the derived ones, so a person's edit of the terms is never touched.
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
  realtorShareAmount: egpMoney(m.realtorShare),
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
  const [deals, payments] = await Promise.all([
    api.readAll<DealRecord>('deals', DEAL_FIELDS),
    api.readAll<{ dealId: string | null; purpose: Purpose | null; amount: Money; paidAt: string }>('dealPayments', `dealId purpose amount ${MONEY} paidAt`),
  ]);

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
        realtorShare: amount(d.realtorShareAmount),
      },
    })),
    payments.map((p) => ({ dealId: p.dealId, purpose: p.purpose, amount: amount(p.amount), paidAt: p.paidAt })),
  );

  const written = await api.updateByValue('Deal', 'Deals', plan.changes, toFields);
  const summary = {
    read: { deals: deals.length, payments: payments.length },
    written,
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
  handler: tracked(deals, 'dealMoney', handler),
  cronTriggerSettings: { pattern: '*/5 * * * *' },
});
