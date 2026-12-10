import { defineModule, event } from 'src/command-center/contract';
import { isolate } from 'src/command-center/emit';
import { BUYER_STAGES } from 'src/fields/person-buyer-stage.field';
import { SELLER_STAGES } from 'src/fields/person-seller-stage.field';
import { LOGIC_FUNCTION } from 'src/ids';

export type Side = 'buyer' | 'seller';
// A price as the record holds it: EGP (or another currency) amount, null when empty.
export type Price = { amount: number | null; currency: string | null };

const STAGE_LABEL: Record<Side, Record<string, string>> = {
  buyer: Object.fromEntries(BUYER_STAGES.map(([key, label]) => [key, label])),
  seller: Object.fromEntries(SELLER_STAGES.map(([key, label]) => [key, label])),
};
const stage = (side: Side, key: string | null) => (key === null ? 'من غير مرحلة' : (STAGE_LABEL[side][key] ?? key));
const price = (p: Price) =>
  p.amount === null ? 'من غير سعر' : `${p.amount.toLocaleString('en-US')} ${p.currency === 'EGP' || p.currency === null ? 'ج' : p.currency}`;

// "<what happened>: <name>", or the line alone when the record had no name yet: a record made with New in
// Twenty's UI is saved empty and named afterwards, so its created event carries ''. The row's الشخص / العرض
// link shows the record's current name either way.
const about = (line: string, name: string) => (name.trim() ? `${line}: ${isolate(name)}` : line);

// The CRM: people and their stages, listings, wishes and matches. Human edits come in through one narrow trigger
// per event; the match and freshness jobs emit their own events in the run that made the change.
export const crm = defineModule({
  id: 'crm',
  label: 'العملاء والعروض',
  events: {
    'person.created': event<{ v: 1; name: string }>({
      version: 1,
      subject: 'person',
      source: { trigger: { eventName: 'person.created' } },
      line: (p) => about(`عميل جديد`, p.name),
    }),
    'lead.stage_changed': event<{ v: 1; name: string; side: Side; from: string | null; to: string | null }>({
      version: 1,
      subject: 'person',
      source: { trigger: { eventName: 'person.updated', updatedFields: ['buyerStage', 'sellerStage'] } },
      line: (p) =>
        about(`${p.side === 'buyer' ? 'مشتري' : 'بايع'} اتنقل من ${stage(p.side, p.from)} لـ ${stage(p.side, p.to)}`, p.name),
    }),
    'listing.created': event<{ v: 1; name: string; askingPrice: Price }>({
      version: 1,
      subject: 'listing',
      source: { trigger: { eventName: 'listing.created' } },
      line: (p) => about(`عرض جديد`, p.name),
    }),
    'listing.price_changed': event<{ v: 1; name: string; from: Price; to: Price }>({
      version: 1,
      subject: 'listing',
      source: { trigger: { eventName: 'listing.updated', updatedFields: ['askingPrice'] } },
      line: (p) => about(`سعر العرض اتغير من ${price(p.from)} لـ ${price(p.to)}`, p.name),
    }),
    'wish.created': event<{ v: 1; name: string }>({
      version: 1,
      subject: 'wish',
      source: { trigger: { eventName: 'wish.created' } },
      line: (p) => about(`طلب جديد`, p.name),
    }),
    'match.created': event<{ v: 1; name: string; fit: string }>({
      version: 1,
      subject: 'match',
      source: { jobs: [LOGIC_FUNCTION.matchRecent, LOGIC_FUNCTION.matchNightly] },
      line: (p) => about(`مطابقة جديدة`, p.name),
    }),
    'listing.unconfirmed': event<{ v: 1; name: string }>({
      version: 1,
      subject: 'listing',
      source: { jobs: [LOGIC_FUNCTION.listingFreshness] },
      line: (p) => about(`عرض محتاج تأكيد من المالك`, p.name),
    }),
    'listing.withdrawn': event<{ v: 1; name: string }>({
      version: 1,
      subject: 'listing',
      source: { jobs: [LOGIC_FUNCTION.listingFreshness] },
      line: (p) => about(`عرض اتسحب لأن محدش أكده`, p.name),
    }),
  },
  commands: {},
  decisions: {},
  reactions: {},
  // The cron jobs only: the trigger functions run on human edits, so their silence says nothing (manifest.spec).
  health: {
    functions: [
      LOGIC_FUNCTION.matchRecent,
      LOGIC_FUNCTION.matchNightly,
      LOGIC_FUNCTION.listingFreshness,
      LOGIC_FUNCTION.areaPriceRollup,
      LOGIC_FUNCTION.brokerRecent,
      LOGIC_FUNCTION.brokerNightly,
      LOGIC_FUNCTION.officeNightly,
    ],
  },
  // What the app's jobs and its post-install hook write (src/jobs, src/logic-functions, src/make-it-ours).
  writes: [
    'match.*', // match-recent, match-nightly: create, dismiss, restore
    'wishArea.name', // match-recent, match-nightly
    'task.*', // listing-freshness: create, kind, status, assignee
    'taskTarget.*', // listing-freshness
    'listing.status', // listing-freshness
    'listing.askingGapPercent', // area-price-rollup
    'area.medianPricePerM2', // area-price-rollup
    'property.marketEstimate', // area-price-rollup
    'person.brokerLikelihood', // broker-recent, broker-nightly; never person.brokerStatus, the human's call
    'person.postsSeen',
    'person.propertiesSeen',
    'person.groupsSeen',
    'company.listingsSeen', // office-nightly
    'person.deletedAt', // make-it-ours: Twenty's sample records to the trash
    'company.deletedAt',
    'opportunity.deletedAt',
    'dashboard.deletedAt',
    'opsEvent.*', // emit()
  ],
});
