import { defineLogicFunction } from 'twenty-sdk/define';

import { deals } from 'src/command-center/modules/deals.module';
import { amount, chunks, createApi, egpMoney, guardOn, type Money, WRITE_CONCURRENCY } from 'src/jobs/api';
import { commissionFields, confirmedPayoutIds } from 'src/jobs/commission';
import {
  type Collection,
  type DealMoney,
  type DealType,
  planDealMoney,
  type Purpose,
  shareNames,
  type Stage,
} from 'src/jobs/deal-money';
import { partnerTerms } from 'src/jobs/partner-terms';
import { trackedFunction } from 'src/running/track';

type SideFields<S extends string> = Record<`${S}Expected` | `${S}Collected` | `${S}Uncollected`, Money> & Record<`${S}Collection`, Collection>;
type DealRecord = SideFields<'buyer'> &
  SideFields<'seller'> & {
    id: string;
    updatedAt: string;
    stage: Stage;
    dealType: DealType;
    soldPrice: Money;
    buyerPercent: number;
    buyerAgreedAmount: Money;
    sellerPercent: number;
    sellerAgreedAmount: Money;
    partnerSharePercent: number | null;
    partnerTermsHistory: string | null;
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
const DEAL_FIELDS = `id updatedAt stage dealType soldPrice ${MONEY} ${sideFields('buyer')} ${sideFields('seller')} partnerSharePercent partnerTermsHistory partnerOfficeId listingId
  realtorSharePercent realtor { realtorSharePercent } agreedAt property { sizeM2 } listing { listedAt } commissionUncollected ${MONEY}
  commissionCollection depositAmount ${MONEY} depositAt pricePerM2 ${MONEY} monthsToSell partnerShareAmount ${MONEY}
  partnerPaidAmount ${MONEY} partnerOwedAmount ${MONEY} realtorShareAmount ${MONEY}`;
const SHARE_FIELDS = 'id name listingId officeId sharePercent sharedAt listing { name } office { name }';
type ShareRecord = {
  id: string;
  name: string | null;
  listingId: string | null;
  officeId: string | null;
  sharePercent: number | null;
  sharedAt: string;
  listing: { name: string | null } | null;
  office: { name: string | null } | null;
};

const toFields = (m: DealMoney) => ({
  ...m.fill,
  ...commissionFields(m),
  pricePerM2: egpMoney(m.pricePerM2),
  monthsToSell: m.monthsToSell,
  partnerShareAmount: egpMoney(m.partnerShare),
  partnerPaidAmount: egpMoney(m.partnerPaid),
  partnerOwedAmount: egpMoney(m.partnerOwed),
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
  // Capture revisions first so old payments cannot be paired with a post-correction deal.
  const deals = await api.readAll<DealRecord>('deals', DEAL_FIELDS);
  const [payments, shareRecords] = await Promise.all([
    api.readAll<{ id: string; dealId: string | null; purpose: Purpose | null; amount: Money; paidAt: string; receiptHistory: string | null }>(
      'dealPayments', `id dealId purpose amount ${MONEY} paidAt receiptHistory`,
    ),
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

  const side = (d: DealRecord, s: 'buyer' | 'seller') => ({
    expected: amount(d[`${s}Expected`]),
    collected: amount(d[`${s}Collected`]),
    uncollected: amount(d[`${s}Uncollected`]),
    status: d[`${s}Collection`],
  });
  const payouts = confirmedPayoutIds(deals);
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
      partner: d.partnerOfficeId ? partnerTerms(d, shares) : null,
      realtorSharePercent: d.realtorSharePercent,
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
    payments.filter((p) => !payouts.has(p.id) || (payouts.get(p.id) === p.dealId && p.purpose === 'PARTNER_PAYOUT'))
      .map((p) => ({ ...p, amount: amount(p.amount) })),
  );

  // Fill missing terms and write their balances in one mutation against the same revision.
  const revisions = new Map(deals.map((d) => [d.id, d.updatedAt]));
  let written = 0;
  let filledPercents = 0;
  for (const batch of chunks(plan.changes, WRITE_CONCURRENCY)) {
    await Promise.all(batch.map(async (change) => {
      const count = await api.updateByValue('Deal', 'Deals', [change], toFields, guardOn(revisions.get(change.id)!));
      written += count;
      if (Object.keys(change.value.fill).length) filledPercents += count;
    }));
  }
  const namedShares = await api.updateByValue('ListingShare', 'ListingShares', shareNames(shares), (name) => ({ name }));
  const summary = {
    read: { deals: deals.length, payments: payments.length, shares: shares.length },
    written,
    filledPercents,
    editedMeanwhile: plan.changes.length - written,
    namedShares,
    skippedPayments: plan.skipped,
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(deals, 'dealMoney', handler),
  name: 'deal-money',
  description: 'Every 5 minutes: the commission per side of every deal, expected vs collected, from its payments',
  timeoutSeconds: 120,
  cronTriggerSettings: { pattern: '*/5 * * * *' },
});
