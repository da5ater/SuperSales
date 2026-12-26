import { defineModule, event, job, type Price } from 'src/command-center/contract';
import { CRM_DECISIONS } from 'src/command-center/crm/decisions';
import { about, price, type Side, stage } from 'src/command-center/crm/labels';
import { isolate } from 'src/command-center/emit';
import { type PriorityBuyer } from 'src/decisions/buyer-priority';
import { LOGIC_FUNCTION, LOGIC_FUNCTION_B114, LOGIC_FUNCTION_B16, LOGIC_FUNCTION_B64, LOGIC_FUNCTION_B68, LOGIC_FUNCTION_B6C } from 'src/ids';
import { type ChainStep, type Reason, REASON_LINE } from 'src/jobs/lead-lifecycle';

type SaleState = { sellerId: string | null; sellerName: string; readiness: string | null };
const saleLabel = ({ sellerId, sellerName, readiness }: SaleState) => {
  const funds = readiness === 'READY' ? 'الفلوس جاهزة' : readiness === 'MUST_SELL_FIRST' ? 'لازم يبيع الأول' : 'الفلوس مش معروفة';
  return sellerId ? `${isolate(sellerName || sellerId)} (${funds})` : `من غير بائع (${funds})`;
};

export const crm = defineModule({
  id: 'crm',
  pulse: 'shown',
  label: 'العملاء والعروض',
  events: {
    'buyer.priority': event<{ v: 1; name: string; by: string; hot: boolean; reason: string }>({
      version: 1,
      subject: 'person',
      source: { jobs: [LOGIC_FUNCTION.buyerPriority] },
      line: (p) => about(p.hot ? 'اتحددت أولوية' : 'اتلغت أولوية', p.name),
    }),
    'buyer.snapshot': event<{ v: 1; name: string; by: string; buyers: PriorityBuyer[] }>({
      version: 1,
      subject: 'person',
      source: { jobs: [LOGIC_FUNCTION.buyerPriority] },
      line: (p) => about('اتحفظت مقارنة', p.name),
    }),
    'viewing.created': event<{ v: 1; name: string; viewingId: string; buyerId?: string | null; status: string; statusChanged: boolean; startsAt: string | null }>({
      version: 1,
      subject: 'person',
      source: { trigger: { eventName: 'viewing.created', follows: { 'viewing.*': 'A new tour stop records its initial status once.' } } },
      line: (p) => about('اتسجلت حالة', p.name),
    }),
    'viewing.status': event<{
      v: 1; name: string; viewingId: string; buyerId?: string | null; status: string; statusChanged: boolean; startsAt: string | null;
      previousBuyerId?: string | null; previousStatus?: string; previousStartsAt?: string | null;
    }>({
      version: 1,
      subject: 'person',
      source: { trigger: {
        eventName: 'viewing.updated', updatedFields: ['status', 'startsAt', 'buyer'],
        follows: { 'viewing.*': 'A tour update records one fact per changed status, time or buyer and never writes back to a viewing.' },
      } },
      line: (p) => about('اتغيّرت حالة', p.name),
    }),
    'person.created': event<{ v: 1; name: string }>({
      version: 1,
      subject: 'person',
      source: {
        trigger: {
          eventName: 'person.created',
          follows: { 'person.*': 'the realtor line creates at most one owner per confirmed draft (one تمام), a real new person this event reports' },
        },
      },
      line: (p) => about(`عميل جديد`, p.name),
    }),
    'lead.stage_changed': event<{ v: 1; name: string; side: Side; from: string | null; to: string | null }>({
      version: 1,
      subject: 'person',
      source: {
        trigger: {
          eventName: 'person.updated',
          updatedFields: ['buyerStage', 'sellerStage', 'sellFirstLead', 'moneyReadiness'],
          follows: {
            'person.buyerStage':
              'person-merge fills an empty stage from a duplicate once per merge (one guarded keeper update per cluster), which is a real stage change',
            'person.sellerStage':
              'person-merge fills an empty stage from a duplicate once per merge (one guarded keeper update per cluster), which is a real stage change',
            'person.*': 'the realtor line only creates an owner, one per confirmed draft, with no stage; a create is not an update',
          },
        },
      },
      line: (p) =>
        about(`${p.side === 'buyer' ? 'مشتري' : 'بايع'} اتنقل من ${stage(p.side, p.from)} لـ ${stage(p.side, p.to)}`, p.name),
    }),
    'lead.sale_changed': event<{ v: 1; name: string; from: SaleState; to: SaleState }>({
      version: 1,
      subject: 'person',
      source: { jobs: [LOGIC_FUNCTION.crmLeadStageChanged] },
      line: (p) => about(`البيعة اتغيّرت من ${saleLabel(p.from)} لـ ${saleLabel(p.to)}`, p.name),
    }),
    'listing.created': event<{ v: 1; name: string; askingPrice: Price }>({
      version: 1,
      subject: 'listing',
      source: {
        trigger: {
          eventName: 'listing.created',
          follows: { 'listing.*': 'the realtor line creates one listing per confirmed draft (one تمام), a real new listing this event reports' },
        },
      },
      line: (p) => about(`عرض جديد`, p.name),
    }),
    'listing.price_changed': event<{ v: 1; name: string; from: Price; to: Price }>({
      version: 1,
      subject: 'listing',
      source: {
        trigger: { eventName: 'listing.updated', updatedFields: ['askingPrice'], follows: { 'listing.*': 'the realtor line creates one listing per confirmed draft (one تمام), and a create is not an update' } },
      },
      line: (p) => about(`سعر العرض اتغير من ${price(p.from)} لـ ${price(p.to)}`, p.name),
    }),
    'wish.created': event<{ v: 1; name: string }>({
      version: 1,
      subject: 'wish',
      source: {
        trigger: {
          eventName: 'wish.created',
          follows: {
            'wish.*': 'group-sort creates one wish per request post, at most 50 posts a run every five minutes, and each is a new wish this event reports',
          },
        },
      },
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
    'lead.reminded': event<{ v: 1; name: string; side: Side; stage: string; step: ChainStep; reason: Reason; silentDays: number }>({
      version: 1,
      subject: 'person',
      source: { jobs: [LOGIC_FUNCTION_B6C.leadLifecycle] },
      line: (p) =>
        about(
          {
            nudge: `${p.side === 'buyer' ? 'مشتري' : 'بايع'} ساكت من ${p.silentDays} يوم (${REASON_LINE[p.reason]})`,
            escalation: `لسه ساكت من ${p.silentDays} يوم (${REASON_LINE[p.reason]})`,
            close: `ساكت من ${p.silentDays} يوم: نقفله ضاع؟`,
          }[p.step],
          p.name,
        ),
    }),
    'lead.first_reply': event<{ v: 1; name: string; minutes: number; kept: boolean }>({
      version: 1,
      subject: 'person',
      source: { jobs: [LOGIC_FUNCTION_B6C.leadLifecycle] },
      line: (p) => about(p.kept ? `اترد عليه في ${p.minutes} دقيقة` : `اترد عليه متأخر: بعد ${p.minutes} دقيقة`, p.name),
    }),
    'person.merged': event<{
      v: 1;
      name: string;
      duplicateId: string;
      duplicateName: string;
      copiedBuyerStageEventId?: string;
      conflicts: { field: string; keeperValue: unknown; value: unknown }[];
    }>({
      version: 1,
      subject: 'person',
      source: { jobs: [LOGIC_FUNCTION_B64.personMergeRecent, LOGIC_FUNCTION_B64.personMergeNightly] },
      line: (p) =>
        about(
          `اتدمج فيه ${p.duplicateName.trim() ? isolate(p.duplicateName) : 'شخص من غير اسم'} (نفس الرقم)${p.conflicts.length ? `، ${p.conflicts.length} قيمة مختلفة في الملاحظة` : ''}`,
          p.name,
        ),
    }),
  },
  commands: {},
  decisions: CRM_DECISIONS,
  // What each person's stage still needs (B16 slice 5), kept current on the facts it reads. Nothing here listens
  // to person.stageMissing, the one field the job writes. The موثّق badge (#114) likewise: nothing listens to
  // listing.trustedUntil.
  reactions: {
    stageGaps: {
      function: LOGIC_FUNCTION_B16.stageGaps,
      trigger: {
        // person.* so a card made in a board's stage column (a create that already has a stage) computes at once.
        eventName: 'person.*',
        updatedFields: ['buyerStage', 'sellerStage', 'phones', 'leadSource', 'moneyReadiness', 'bookedAt', 'viewingMode', 'lostReason'],
      },
      follows: {
        'person.buyerStage': 'person-merge fills an empty stage from a duplicate once per merge (one guarded keeper update per cluster), so the keeper\'s gaps are worked out once',
        'person.sellerStage': 'person-merge fills an empty stage from a duplicate once per merge (one guarded keeper update per cluster), so the keeper\'s gaps are worked out once',
        'person.deletedAt': 'make-it-ours trashes Twenty\'s sample people once at install; a trashed person has no board, so one run clears nothing that matters',
        'person.*': 'the realtor line creates at most one owner per تمام, which is one run for that person; person-merge fills the keeper once per merge and leaves stageMissing to this run (it is computed, never merged)',
      },
    },
    stageGapsWish: {
      function: LOGIC_FUNCTION_B16.stageGapsWish,
      trigger: { eventName: 'wish.*', updatedFields: ['buyer', 'budgetMax', 'status'] },
      follows: {
        'wish.*': 'group-sort creates up to 50 buyer-less wishes per 5-minute run, which have no person to recompute; person-merge repoints wish.buyer once per merged duplicate, one run for the keeper',
      },
    },
    stageGapsListing: {
      function: LOGIC_FUNCTION_B16.stageGapsListing,
      trigger: { eventName: 'listing.*', updatedFields: ['owner'] },
      follows: {
        'listing.*': 'the realtor line creates one listing per confirmed draft (one تمام), whose owner is then worked out once; person-merge repoints listing.owner once per merged duplicate, one run for the keeper',
      },
    },
    listingTrust: {
      function: LOGIC_FUNCTION_B114.listingTrust,
      trigger: { eventName: 'listing.*', updatedFields: ['property', 'dealType', 'status', 'lastConfirmedAt', 'visitedAt', 'visitPhoto', 'visitApprovedFor'] },
      follows: {
        'listing.*': 'the realtor line creates one listing per confirmed draft (one تمام), whose badge is then worked out once',
        'listing.status': 'listing-freshness moves a listing out of AVAILABLE once per lapsed period, and the المالك أكد approve moves one back per click: each is the badge dropping or returning',
        'listing.lastConfirmedAt': 'the المالك أكد approve writes it for one listing per click, which is the badge\'s confirmed part moving on',
        'listing.visitApprovedFor': 'the صورة الزيارة approve writes it for one listing per click, which is the badge\'s visited part turning true',
      },
    },
    listingTrustProperty: {
      function: LOGIC_FUNCTION_B114.listingTrustProperty,
      trigger: { eventName: 'property.*', updatedFields: ['papersCheckedAt'] },
      follows: {
        'property.*': 'the realtor line creates one property per confirmed draft (one تمام), which has no listings yet, so its run reads nothing',
      },
    },
  },
  // The cron jobs only: the trigger functions run on human edits, so their silence says nothing (manifest.spec).
  // Every five minutes: 30 minutes quiet; nightly: 26 hours.
  health: {
    jobs: {
      matchRecent: { quietMinutes: 30 },
      matchNightly: { quietMinutes: 1560 },
      listingFreshness: { quietMinutes: 1560 },
      areaPriceRollup: { quietMinutes: 1560 },
      brokerRecent: { quietMinutes: 30 },
      brokerNightly: { quietMinutes: 1560 },
      leadLifecycle: { quietMinutes: 1560 },
      officeNightly: { quietMinutes: 1560 },
      nurture: { quietMinutes: 1560 },
      personMergeRecent: { quietMinutes: 30 },
      personMergeNightly: { quietMinutes: 1560 },
      stageGaps: { quietMinutes: 1560 },
    },
  },
  switches: {
    matching: { label: 'المطابقة', jobs: ['matchRecent', 'matchNightly'] },
    stageGaps: { label: 'ناقص للمرحلة', jobs: ['stageGaps', 'stageGapsWish', 'stageGapsListing'] },
    // What an edit missed while off, a run of listing-trust with no record (executeOneLogicFunction) repairs.
    trust: { label: 'موثّق', jobs: ['listingTrust', 'listingTrustProperty'] },
  },
  // The five-minute jobs beat every 15 s, the nightly ones every 30 s; the event triggers run on one edit each.
  jobs: {
    matchRecent: job('مطابقة اللي اتغير', { function: LOGIC_FUNCTION.matchRecent }, { stop: true }),
    matchNightly: job('مطابقة كل العروض بالليل', { function: LOGIC_FUNCTION.matchNightly }, { stop: true }),
    listingFreshness: job('تأكيد العروض القديمة', { function: LOGIC_FUNCTION.listingFreshness }),
    areaPriceRollup: job('أسعار المناطق', { function: LOGIC_FUNCTION.areaPriceRollup }),
    brokerRecent: job('كشف السماسرة', { function: LOGIC_FUNCTION.brokerRecent }, { stop: true }),
    brokerNightly: job('كشف السماسرة بالليل', { function: LOGIC_FUNCTION.brokerNightly }, { stop: true }),
    leadLifecycle: job('تذكيرات العملاء الساكتين', { function: LOGIC_FUNCTION_B6C.leadLifecycle }),
    officeNightly: job('عروض المكاتب', { function: LOGIC_FUNCTION.officeNightly }),
    nurture: job('تسخين العملاء', { function: LOGIC_FUNCTION_B68.nurture }),
    personMergeRecent: job('دمج الأرقام المكررة', { function: LOGIC_FUNCTION_B64.personMergeRecent }, { stop: true }),
    personMergeNightly: job('دمج الأرقام المكررة بالليل', { function: LOGIC_FUNCTION_B64.personMergeNightly }, { stop: true }),
    stageGaps: job('ناقص للمرحلة', { function: LOGIC_FUNCTION_B16.stageGaps }),
    stageGapsWish: job('ناقص للمرحلة: طلب', { function: LOGIC_FUNCTION_B16.stageGapsWish }, { lane: 'hidden' }),
    stageGapsListing: job('ناقص للمرحلة: عرض', { function: LOGIC_FUNCTION_B16.stageGapsListing }, { lane: 'hidden' }),
    listingTrust: job('موثّق: عرض', { function: LOGIC_FUNCTION_B114.listingTrust }, { lane: 'hidden' }),
    listingTrustProperty: job('موثّق: عقار', { function: LOGIC_FUNCTION_B114.listingTrustProperty }, { lane: 'hidden' }),
    personCreated: job('حدث: عميل جديد', { function: LOGIC_FUNCTION.crmPersonCreated }, { lane: 'hidden' }),
    viewingCreated: job('حدث: معاينة جديدة', { function: LOGIC_FUNCTION.crmViewingCreated }, { lane: 'hidden' }),
    viewingStatus: job('حدث: حالة المعاينة', { function: LOGIC_FUNCTION.crmViewingStatus }, { lane: 'hidden' }),
    leadStageChanged: job('حدث: مرحلة عميل أو بيعة', { function: LOGIC_FUNCTION.crmLeadStageChanged }, { lane: 'hidden' }),
    listingCreated: job('حدث: عرض جديد', { function: LOGIC_FUNCTION.crmListingCreated }, { lane: 'hidden' }),
    listingPriceChanged: job('حدث: سعر عرض', { function: LOGIC_FUNCTION.crmListingPriceChanged }, { lane: 'hidden' }),
    wishCreated: job('حدث: طلب جديد', { function: LOGIC_FUNCTION.crmWishCreated }, { lane: 'hidden' }),
  },
  // What the app's jobs and its post-install hook write (src/jobs, src/logic-functions, src/make-it-ours).
  writes: [
    'match.*', // match-recent, match-nightly: create, dismiss, restore, NEW to OFFERED for a pair proposed by hand
    'wishArea.name', // match-recent, match-nightly
    'proposal.*', // decisions: اتعرضت عليه logs it; match-recent, match-nightly: for a match moved past جديدة
    'proposal.name', // match-recent, match-nightly, only while empty
    'task.*', // listing-freshness, lead-lifecycle: create, kind, status, assignee; decisions: DONE
    'taskTarget.*', // listing-freshness, lead-lifecycle
    'call.*', // decisions: كلمته and اتابعت log the contact as a Call
    'viewing.*', // manual calls: book, move or cancel a shared tour
    'person.firstReplyAt', // lead-lifecycle, only while empty
    'person.replySpeed', // lead-lifecycle
    'person.nurtureGroup', // nurture
    'person.lastContactAt',
    'person.nurtureDueAt',
    'listing.status', // listing-freshness; decisions: UNCONFIRMED back to AVAILABLE
    'listing.lastConfirmedAt', // decisions: المالك أكد
    'listing.visitApprovedAt', // decisions: الصورة تمام, one person's click through the app, never a job
    'listing.visitApprovedFor', // decisions: الصورة تمام, with visitApprovedAt
    'listing.trustedUntil', // listing-trust, listing-trust-property
    'person.followUpAt', // decisions: اتابعت
    'listing.askingGapPercent', // area-price-rollup
    'area.priceAudit',
    'area.medianPricePerM2', // area-price-rollup
    'property.marketEstimate', // area-price-rollup
    'person.brokerLikelihood', // broker-recent, broker-nightly; never person.brokerStatus, the human's call
    'person.brokerStatus', // decisions: أيوه سمسار, one person's click through the app, never a job
    'person.stageMissing', // stage-gaps
    'person.postsSeen',
    'person.propertiesSeen',
    'person.groupsSeen',
    'company.listingsSeen', // office-nightly
    'person.deletedAt', // make-it-ours: Twenty's sample records to the trash
    'company.deletedAt',
    'opportunity.deletedAt',
    'dashboard.deletedAt',
    'opsEvent.*', // emit()
    'decisionMark.*', // decisions: skip and snooze
    'listingSeen.*', // new-listings routes: a user opened a listing
    'person.mergedInto', // person-merge-recent, person-merge-nightly: on a duplicate, then it goes to the trash
    // person-merge also fills any empty Person field of the keeper from a duplicate (the fields come from the
    // metadata); the stages are listed because lead.stage_changed listens to them, and follows them.
    'person.buyerStage',
    'person.sellerStage',
    'note.*', // person-merge: the merge Note on the keeper
    'noteTarget.*',
    // person-merge also moves every reference to a duplicate (any object's relation to Person, found in the
    // metadata) to the keeper; wish.buyer and listing.owner are listened to by stage-gaps, so that repoint
    // recomputes the keeper's stageMissing (follows on those two reactions).
  ],
});
