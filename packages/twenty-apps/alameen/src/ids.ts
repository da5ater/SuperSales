import { generateDefaultFieldUniversalIdentifier } from 'twenty-sdk/define';
import { v5 } from 'uuid';

export const APPLICATION_UNIVERSAL_IDENTIFIER =
  '723f1765-8d4f-4f03-b568-12cbc34d2d2c';

// Every other universalIdentifier is derived from a stable key under the app's id, so the
// same key always yields the same id. A universalIdentifier is an entity's identity across
// versions: changing a key deletes the entity (and a field's data) and creates a new one.
// src/__tests__/manifest.spec.ts snapshots every id to make that change visible in review.
export const uid = (key: string): string =>
  v5(key, APPLICATION_UNIVERSAL_IDENTIFIER);

// Fields Twenty adds to every object. We redeclare the visible ones with Arabic labels, under the
// id the SDK would give them, so they stay the same field.
const DEFAULT_FIELDS = new Set([
  'name',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'createdBy',
  'updatedBy',
]);

const objectIds = <F extends string>(object: string, fields: readonly F[]) => {
  const objectId = uid(object);

  return {
    object: objectId,
    field: Object.fromEntries(
      fields.map((field) => [
        field,
        DEFAULT_FIELDS.has(field)
          ? generateDefaultFieldUniversalIdentifier({
              objectUniversalIdentifier: objectId,
              fieldName: field,
            })
          : uid(`${object}.${field}`),
      ]),
    ) as Record<F, string>,
  };
};

const DEFAULT = ['name', 'createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy'] as const;

export const AREA = objectIds('area', [
  ...DEFAULT,
  'ring',
  'medianPricePerM2',
  'priceAudit',
  'properties',
  'offices',
  'wishAreas',
]);

export const PROPERTY = objectIds('property', [
  ...DEFAULT,
  'propertyType',
  'area',
  'street',
  'onMainStreet',
  'isCorner',
  'sizeM2',
  'rooms',
  'receptionLayout',
  'floor',
  'frontage',
  'permittedUse',
  'irrigation',
  'roadAccess',
  'isTopFloor',
  'landShareM2',
  'views',
  'licenceStatus',
  'titleHolder',
  'coOwners',
  'finishing',
  'isNewTower',
  'lift',
  'ownersAssociation',
  'hasElectricityMeter',
  'hasWaterMeter',
  'hasGasMeter',
  'readyToMoveIn',
  'furnishing',
  'monthlyRent',
  'immediateHandover',
  'purpose',
  'notes',
  'papersCheckedAt',
  'papersCheckedBy',
  'papersSeen',
  'latitude',
  'longitude',
  'marketStatus',
  'ourEstimate',
  'ourEstimateAt',
  'marketEstimate',
  'sightings',
  'listings',
  'opsEvents',
  'deals',
  'viewings',
]);

export const SIGHTING = objectIds('sighting', [
  ...DEFAULT,
  'property',
  'source',
  'postUrl',
  'contentHash',
  'poster',
  'seenAt',
  'recordedAt',
  'price',
  'priceUnit',
  'notes',
  'dealType',
  'matches',
]);

export const LISTING = objectIds('listing', [
  ...DEFAULT,
  'property',
  'owner',
  'status',
  'lastConfirmedAt',
  'listedAt',
  'askingPrice',
  'bottomPrice',
  'priceDropPlan',
  'downPaymentPercent',
  'installmentYears',
  'negotiable',
  'bumpFrequency',
  'dealType',
  'netPriceToSeller',
  'feePaperSignedAt',
  'askingGapPercent',
  'matches',
  'opsEvents',
  'sourcedBy',
  'deals',
  'viewings',
  'marketingCampaigns',
  // #114: the موثّق badge. Our visit photo and its time, Mohamed's approval of it (when, and which visit), and the
  // derived end date.
  'visitPhoto',
  'visitedAt',
  'visitApprovedAt',
  'visitApprovedFor',
  'trustedUntil',
]);

// A buyer's wish (طلب): what they want and can pay. Matching reads only the Wish, never the Person.
export const WISH = objectIds('wish', [
  ...DEFAULT,
  'buyer',
  'status',
  'dealType',
  'propertyTypes',
  'wishAreas',
  'budgetMin',
  'budgetMax',
  'paymentMode',
  'downPaymentMax',
  'installmentYearsMin',
  'moveInBy',
  'notes',
  'matches',
]);

// One area of a Wish: the junction that lets a Wish name several areas.
export const WISH_AREA = objectIds('wishArea', [...DEFAULT, 'wish', 'area']);

// A Wish met by a Listing or a Sighting, written only by the match jobs.
export const MATCH = objectIds('match', [...DEFAULT, 'wish', 'buyer', 'listing', 'sighting', 'fit', 'status']);

// One thing that happened (الأحداث), written by the command center's emit() only (src/command-center).
export const OPS_EVENT = objectIds('opsEvent', [
  ...DEFAULT,
  'eventType',
  'module',
  'version',
  'occurredAt',
  'subjectObject',
  'subjectId',
  'person',
  'property',
  'listing',
  'actorId',
  'payload',
]);

// A person's skip or snooze of one decision, written only by the decisions queue (src/decisions).
export const DECISION_MARK = objectIds('decisionMark', [...DEFAULT, 'action', 'until', 'version']);
export const RELEASE_PLAN = objectIds('releasePlan', [...DEFAULT, 'version']);
export const SHOOT_DECISION = objectIds('shootDecision', [...DEFAULT, 'version']);
// A call, WhatsApp chat or meeting with a Person: what came of it and which script, offer and funnel we used.
export const CALL = objectIds('call', [
  ...DEFAULT,
  'person',
  'calledAt',
  'channel',
  'outcome',
  'emotion',
  'scriptVersion',
  'offerVersion',
  'funnelVersion',
  'recording',
]);

// A buyer seeing a property (معاينة), booked by one of our realtors.
export const VIEWING = objectIds('viewing', [
  ...DEFAULT,
  'startsAt',
  'status',
  'mode',
  'outcome',
  'buyer',
  'property',
  'listing',
  'realtor',
  'alsoWent',
  'feePercent',
  'feeAgreedAt',
  'feeCall',
  'viewingFee',
  'notes',
]);

// A sale or rent we brokered (صفقة): its terms per side, and the money the deal-money job derives from them.
export const DEAL = objectIds('deal', [
  ...DEFAULT,
  'stage',
  'dealType',
  'property',
  'listing',
  'buyer',
  'seller',
  'realtor',
  'partnerOffice',
  'askingPrice',
  'soldPrice',
  'agreedAt',
  'collectionDueDate',
  'collectionFollowUpDate',
  'buyerFoundVia',
  'propertyFoundVia',
  'buyerPercent',
  'buyerAgreedAmount',
  'sellerPercent',
  'sellerAgreedAmount',
  'partnerSharePercent',
  'partnerTermsHistory',
  'realtorSharePercent',
  'notes',
  'buyerExpected',
  'buyerCollected',
  'buyerUncollected',
  'buyerCollection',
  'sellerExpected',
  'sellerCollected',
  'sellerUncollected',
  'sellerCollection',
  'commissionUncollected',
  'commissionCollection',
  'depositAmount',
  'depositAt',
  'pricePerM2',
  'monthsToSell',
  'partnerShareAmount',
  'realtorShareAmount',
  'payments',
]);

// Money paid on a Deal (دفعة): one row per payment, never edited by a job.
export const DEAL_PAYMENT = objectIds('dealPayment', [...DEFAULT, 'deal', 'purpose', 'amount', 'paidAt', 'method', 'notes', 'receiptHistory']);

// The reverse sides of B8's relations on Twenty's own Person and Company. Their own constant, not inside
// PERSON or OFFICE: only the uid keys must stay stable.
export const B8_REVERSE = {
  personViewingsAsBuyer: uid('person.viewingsAsBuyer'),
  personViewingsLed: uid('person.viewingsLed'),
  personDealsAsBuyer: uid('person.dealsAsBuyer'),
  personDealsAsSeller: uid('person.dealsAsSeller'),
  personDealsLed: uid('person.dealsLed'),
  companyPartnerDeals: uid('company.partnerDeals'),
};

// The jobs: cron logic functions, and the CRM event triggers.
export const LOGIC_FUNCTION = {
  areaPriceRollup: uid('logicFunction.areaPriceRollup'),
  listingFreshness: uid('logicFunction.listingFreshness'),
  matchRecent: uid('logicFunction.matchRecent'),
  matchNightly: uid('logicFunction.matchNightly'),
  crmPersonCreated: uid('logicFunction.crmPersonCreated'),
  crmLeadStageChanged: uid('logicFunction.crmLeadStageChanged'),
  crmListingCreated: uid('logicFunction.crmListingCreated'),
  crmListingPriceChanged: uid('logicFunction.crmListingPriceChanged'),
  crmWishCreated: uid('logicFunction.crmWishCreated'),
  decisions: uid('logicFunction.decisions'),
  decisionsAct: uid('logicFunction.decisionsAct'),
  brokerRecent: uid('logicFunction.brokerRecent'),
  brokerNightly: uid('logicFunction.brokerNightly'),
  dealMoney: uid('logicFunction.dealMoney'),
  priceSources: uid('logicFunction.priceSources'),
  listingGallery: uid('logicFunction.listingGallery'),
  officeNightly: uid('logicFunction.officeNightly'),
  newListings: uid('logicFunction.newListings'),
  marketingReleases: uid('logicFunction.marketingReleases'),
  marketingEnquiries: uid('logicFunction.marketingEnquiries'),
  marketingMedia: uid('logicFunction.marketingMedia'),
  marketingCampaigns: uid('logicFunction.marketingCampaigns'),
  shootBrief: uid('logicFunction.shootBrief'),
  newListingsSeen: uid('logicFunction.newListingsSeen'),
  buyerPriority: uid('logicFunction.buyerPriority'),
  contactPermission: uid('logicFunction.contactPermission'),
  crmViewingCreated: uid('logicFunction.crmViewingCreated'),
  crmViewingStatus: uid('logicFunction.crmViewingStatus'),
  buyerContext: uid('logicFunction.buyerContext'),
  buyersWaiting: uid('logicFunction.buyersWaiting'),
  scripts: uid('logicFunction.scripts'),
  funnelRates: uid('logicFunction.funnelRates'),
  monthlyTarget: uid('logicFunction.monthlyTarget'),
  postReport: uid('logicFunction.postReport'),
  marketNote: uid('logicFunction.marketNote'),
};

// The القرارات front component on اليوم.
export const DECISIONS_FRONT_COMPONENT = uid('frontComponent.decisions');

export const OFFICE_EVIDENCE_FRONT_COMPONENT = uid('frontComponent.officeEvidence');
export const PRICE_SOURCES_FRONT_COMPONENT = uid('frontComponent.priceSources');

// The photo gallery on a Listing's فيفيا tab.
export const LISTING_GALLERY_FRONT_COMPONENT = uid('frontComponent.listingGallery');

// B17 slice 3: the جديد strip on اليوم, and شافه on a listing's record page.
export const NEW_LISTINGS_FRONT_COMPONENT = uid('frontComponent.newListings');
export const SEEN_BY_FRONT_COMPONENT = uid('frontComponent.seenBy');

// The النسب widget on القمع: close rate and rate per step.
export const FUNNEL_RATES_FRONT_COMPONENT = uid('frontComponent.funnelRates');

// The الهدف الشهري widget on الفلوس: this month against the commission target.
export const MONTHLY_TARGET_FRONT_COMPONENT = uid('frontComponent.monthlyTarget');
export const COMMISSION_FRONT_COMPONENT = uid('frontComponent.commission');

// حصة النهارده on اليوم (#74): today's share of the month's plan, and the gap to the target.
export const TODAY_QUOTA_FRONT_COMPONENT = uid('frontComponent.todayQuota');

// The الإعلانات والبوستات widget on القمع: leads, replies, viewings and deals per post.
export const POST_REPORT_FRONT_COMPONENT = uid('frontComponent.postReport');

// #66: مستنيين ده, the buyers waiting on a listing or a property, on each one's record page.
export const BUYER_CONTEXT_FRONT_COMPONENT = uid('frontComponent.buyerContext');
export const LISTING_BUYERS_WAITING_FRONT_COMPONENT = uid('frontComponent.listingBuyersWaiting');
export const PROPERTY_BUYERS_WAITING_FRONT_COMPONENT = uid('frontComponent.propertyBuyersWaiting');

// One row per (listing, user): the user opened the listing, so it leaves their جديد strip.
export const LISTING_SEEN = objectIds('listingSeen', [...DEFAULT, 'listing', 'userId', 'seenAt']);

export const MARKETING_CAMPAIGN = objectIds('marketingCampaign', [
  ...DEFAULT, 'listing', 'assigneeId', 'dueDate', 'blocker', 'mediaHistory', 'mediaRevision', 'releasePlan', 'releaseRevision', 'stage', 'revision',
  'shootBrief', 'briefRevision',
]);

// Fields we add to Twenty's own Person object.
export const PERSON = {
  postedSightings: uid('person.postedSightings'),
  ownedListings: uid('person.ownedListings'),
  buyerStage: uid('person.buyerStage'),
  sellerStage: uid('person.sellerStage'),
  leadSource: uid('person.leadSource'),
  temperature: uid('person.temperature'),
  followUpAt: uid('person.followUpAt'),
  lostReason: uid('person.lostReason'),
  priceWanted: uid('person.priceWanted'),
  wishes: uid('person.wishes'),
  matches: uid('person.matches'),
  opsEvents: uid('person.opsEvents'),
  calls: uid('person.calls'),
  asksALot: uid('person.asksALot'),
  residence: uid('person.residence'),
  sourceWarmth: uid('person.sourceWarmth'),
  moneyNeededBy: uid('person.moneyNeededBy'),
  brokerStatus: uid('person.brokerStatus'),
  brokerLikelihood: uid('person.brokerLikelihood'),
  postsSeen: uid('person.postsSeen'),
  propertiesSeen: uid('person.propertiesSeen'),
  groupsSeen: uid('person.groupsSeen'),
  sourcedListings: uid('person.sourcedListings'),
  stageMissing: uid('person.stageMissing'),
};

// Fields we add to Twenty's own Company object, shown as Offices (المكاتب).
export const OFFICE = {
  officeType: uid('company.officeType'),
  area: uid('company.area'),
  phones: uid('company.phones'),
  facebookPage: uid('company.facebookPage'),
  relationship: uid('company.relationship'),
  listingsSeen: uid('company.listingsSeen'),
};

// Fields we add to Twenty's own Task object.
export const TASK = {
  taskKind: uid('task.taskKind'),
};

// The اليوم page (src/today) and its menu.
export const TODAY = {
  page: uid('pageLayout.today'),
  tab: uid('pageLayout.today.tab'),
};

// B16: the السوق page (src/page-layouts/market.page-layout.ts) and its menu.
export const MARKET = {
  page: uid('pageLayout.market'),
  tab: uid('pageLayout.market.tab'),
};

// The id field Twenty adds to every object; charts count records over it.
export const idField = (objectUniversalIdentifier: string): string =>
  generateDefaultFieldUniversalIdentifier({ objectUniversalIdentifier, fieldName: 'id' });

// B9: what Vivia answers from. The listing's photos and videos (Media), posts and their numbers (Post,
// Post stat), approved answers (Listing Q&A) and every send of a file to a person (Media send).
export const MEDIA = objectIds('media', [
  ...DEFAULT,
  'file',
  'kind',
  'stage',
  'shot',
  'sortOrder',
  'durationSeconds',
  'visibility',
  'descriptionAr',
  'checksum',
  'whatsappMediaId',
  'whatsappMediaExpiresAt',
  'property',
  'listing',
  'sends',
  'thumbnail',
  'widthPx',
  'heightPx',
]);

export const POST = objectIds('post', [
  ...DEFAULT,
  'listing',
  'channel',
  'postType',
  'url',
  'externalPostId',
  'postedAt',
  'caption',
  'ctaKeyword',
  'stats',
]);

export const FACEBOOK_CONSENT = objectIds('facebookConsent', [...DEFAULT, 'sealedConsent']);

export const PAGE_COMMENT = objectIds('pageComment', [
  ...DEFAULT,
  'pageKey',
  'postKey',
  'commentKey',
  'authorName',
  'replyState',
  'commentText',
  'occurredAt',
  'status',
]);

export const POST_STAT = objectIds('postStat', [
  ...DEFAULT,
  'post',
  'capturedAt',
  'source',
  'reach',
  'plays',
  'watchTimeSeconds',
  'comments',
  'shares',
  'dms',
]);

export const TYPE_QUESTION = objectIds('typeQuestion', [...DEFAULT, 'questionScope', 'reviewState']);

export const LISTING_QUESTION = objectIds('listingQuestion', [
  ...DEFAULT,
  'listing',
  'question',
  'answer',
  'askedAt',
  'askedBy',
  'reviewState',
  'answerApproval',
]);

export const MEDIA_SEND = objectIds('mediaSend', [
  ...DEFAULT,
  'media',
  'person',
  'channel',
  'sentAt',
  'externalMessageId',
  'repliedWithin24h',
]);

// Fields B9 adds to Listing, Property and Person from src/fields, so the shared object files stay as
// they are. Each id is the one LISTING.field etc. would give the key.
export const LISTING_B9 = {
  media: uid('listing.media'),
  posts: uid('listing.posts'),
  questions: uid('listing.questions'),
  limitedReplies: uid('listing.limitedReplies'),
  viviaCheckedAt: uid('listing.viviaCheckedAt'),
  viviaReady: uid('listing.viviaReady'),
  viviaMissing: uid('listing.viviaMissing'),
  viviaProgress: uid('listing.viviaProgress'),
  seenBy: uid('listing.seenBy'),
};

export const PROPERTY_B9 = {
  media: uid('property.media'),
};

export const PERSON_B9 = {
  mediaSends: uid('person.mediaSends'),
  questionsAsked: uid('person.questionsAsked'),
};

// B9's logic functions: readiness has one per trigger (a function takes one database trigger).
export const LOGIC_FUNCTION_B9 = {
  listingReadiness: uid('logicFunction.listingReadiness'),
  propertyReadiness: uid('logicFunction.propertyReadiness'),
  mediaReadiness: uid('logicFunction.mediaReadiness'),
  mediaFile: uid('logicFunction.mediaFile'),
};

// B6c: the lead lifecycle (booked time, the reminder chain, objections, first-reply time). Fields added to
// Person and Call from src/fields, so the shared object files stay as they are; each id is the one PERSON or
// CALL.field would give the key.
export const PERSON_B6C = {
  bookedAt: uid('person.bookedAt'),
  firstMessageAt: uid('person.firstMessageAt'),
  firstReplyAt: uid('person.firstReplyAt'),
  replySpeed: uid('person.replySpeed'),
};

export const CALL_B6C = {
  objections: uid('call.objections'),
};

export const LOGIC_FUNCTION_B6C = {
  leadLifecycle: uid('logicFunction.leadLifecycle'),
};

// B11: the report pages, الفلوس and القمع, each one standalone page with one tab of chart widgets.
export const REPORTS = {
  money: { page: uid('pageLayout.money'), tab: uid('pageLayout.money.tab') },
  funnel: { page: uid('pageLayout.funnel'), tab: uid('pageLayout.funnel.tab') },
};

// B99, the post helper (#99): the listing's upload field, each media's Facebook check and the post it went in,
// and a post's draft state. In their own field files, so the shared object files stay as they are.
export const LISTING_B99 = {
  postUpload: uid('listing.postUpload'),
};

export const MEDIA_B99 = {
  post: uid('media.post'),
  specIssues: uid('media.specIssues'),
};

// B11 slice 4: the post (or ad) a lead came from, and its leads on the post.
export const PERSON_B11 = { sourcePost: uid('person.sourcePost') };
export const POST_B11 = { leads: uid('post.leads') };

export const POST_B99 = {
  status: uid('post.status'),
  publishError: uid('post.publishError'),
  publishStartedAt: uid('post.publishStartedAt'),
  media: uid('post.media'),
};

export const LOGIC_FUNCTION_B99 = {
  postUpload: uid('logicFunction.postUpload'),
  postPublish: uid('logicFunction.postPublish'),
};

// B6 offered log (#65): one row per listing proposed to a buyer, when, and the answer. The reverse lists on
// Person and Listing live in src/fields, so the shared object files stay as they are.
export const PROPOSAL = objectIds('proposal', [...DEFAULT, 'buyer', 'listing', 'proposedAt', 'outcome', 'note']);

export const PERSON_B65 = {
  proposals: uid('person.proposals'),
};

export const LISTING_B65 = {
  proposals: uid('listing.proposals'),
};

// B12 (#51): an offer variable (متغير) tried as an experiment, and which variables were live on each Deal and
// Call, one row per pair, so keep or drop is judged from the deals and calls it ran on.
export const VARIABLE = objectIds('variable', [...DEFAULT, 'status', 'keepRule', 'dropRule', 'checkAfter', 'testLog', 'scriptDraft', 'scriptRevision', 'dealVariables', 'callVariables']);
export const DEAL_VARIABLE = objectIds('dealVariable', [...DEFAULT, 'deal', 'variable', 'shown']);
export const CALL_VARIABLE = objectIds('callVariable', [...DEFAULT, 'call', 'variable', 'shown']);

// The Deal and Call sides of those rows, in their own field files so the shared object files stay as they are.
export const DEAL_B12 = { variables: uid('deal.variables') };
export const CALL_B12 = { variables: uid('call.variables') };
// B8 #69: the viewings whose fee was agreed on a call (Viewing.feeCall's other side).
export const CALL_B69 = { feeViewings: uid('call.feeViewings') };
export const LOGIC_FUNCTION_B12 = { variableRows: uid('logicFunction.variableRows') };

// B6 nurture (#68): who gets the monthly home-value message (owners and past clients), when we last talked to
// them and when they are due again. Written by the nurture job, in their own field files.
export const PERSON_B68 = {
  nurtureGroup: uid('person.nurtureGroup'),
  lastContactAt: uid('person.lastContactAt'),
  nurtureDueAt: uid('person.nurtureDueAt'),
};
export const LOGIC_FUNCTION_B68 = { nurture: uid('logicFunction.nurture') };

// B6 referral tracking (#67): who sent a lead to us, and the reward owed or paid to whoever brought a deal. Both
// live in their own field files so the shared Person and Deal files stay as they are.
export const PERSON_B67 = {
  referredBy: uid('person.referredBy'),
  referrals: uid('person.referrals'),
  referredDeals: uid('person.referredDeals'),
};

export const DEAL_B67 = {
  referrer: uid('deal.referrer'),
  referralReward: uid('deal.referralReward'),
  referralRewardStatus: uid('deal.referralRewardStatus'),
  referralRewardPaidAt: uid('deal.referralRewardPaidAt'),
  referralRewardTerms: uid('deal.referralRewardTerms'),
  referralAgreementRevision: uid('deal.referralAgreementRevision'),
};

// B6 buyer money (#60): whether the buyer's money is ready or tied to a sale, the seller lead that sale is,
// visit or videos only, and the down payment and installment years they can manage. In their own field files,
// so the shared object files stay as they are.
export const PERSON_B60 = {
  moneyReadiness: uid('person.moneyReadiness'),
  sellFirstLead: uid('person.sellFirstLead'),
  saleResolutionId: uid('person.saleResolutionId'),
  buyersWaitingOnSale: uid('person.buyersWaitingOnSale'),
  viewingMode: uid('person.viewingMode'),
  downPaymentAffordable: uid('person.downPaymentAffordable'),
  installmentYearsNeeded: uid('person.installmentYearsNeeded'),
};

// B6 WhatsApp consent (#63): when and how a person agreed to hear from us on WhatsApp, and whether they are in
// the leads-only group and on the broadcast list. Data only: nothing here sends a message.
export const PERSON_B63 = {
  whatsappConsentAt: uid('person.whatsappConsentAt'),
  whatsappConsentHow: uid('person.whatsappConsentHow'),
  whatsappConsentScope: uid('person.whatsappConsentScope'),
  whatsappWithdrawnAt: uid('person.whatsappWithdrawnAt'),
  inLeadsGroup: uid('person.inLeadsGroup'),
  onBroadcastList: uid('person.onBroadcastList'),
};

// B6 call template (#59): what the call template records on each call (seller or buyer side, where the lead came
// from, length, recording consent, commitment, magic statement heard), and the funnel version on the lead and
// the deal, so calls, leads and deals can each be grouped by them. In their own field files.
export const CALL_B59 = {
  branch: uid('call.branch'),
  leadSource: uid('call.leadSource'),
  durationMinutes: uid('call.durationMinutes'),
  recordingConsent: uid('call.recordingConsent'),
  commitment: uid('call.commitment'),
  magicStatementHeard: uid('call.magicStatementHeard'),
};

export const PERSON_B59 = {
  funnelVersion: uid('person.funnelVersion'),
};

export const DEAL_B59 = {
  funnelVersion: uid('deal.funnelVersion'),
};

// B6 one person per phone (#64): the person a duplicate was merged into (and the keeper's list of who was merged
// into it), and the two jobs that merge people sharing a phone. In their own field files.
export const PERSON_B64 = {
  mergedInto: uid('person.mergedInto'),
  mergedFrom: uid('person.mergedFrom'),
};
export const LOGIC_FUNCTION_B64 = {
  personMergeRecent: uid('logicFunction.personMergeRecent'),
  personMergeNightly: uid('logicFunction.personMergeNightly'),
};

// B15 (#77): the Facebook groups we read and each post that came in from them. A request post becomes a Wish with
// no buyer (#49: no Person from a group post); the Wish's list of its posts lives in src/fields. `url`, not
// `link`: Twenty reserves that field name.
export const GROUP = objectIds('group', [...DEFAULT, 'url', 'watched', 'weeklyScore', 'replyMode', 'posts']);
export const GROUP_POST = objectIds('groupPost', [
  ...DEFAULT,
  'postId',
  'group',
  'authorLink',
  'text',
  'postedAt',
  'label',
  'extracted',
  'sortedBy',
  'sortedAt',
  'wish',
  'template',
  'draftReply',
  'sourceCode',
  'topMatches',
  'replyStatus',
  'sortFailures',
  'sortError',
  'sighting',
  'office',
  // B15 slice 6: the group reply agent's shadow-mode decision, and Mohamed's mark on it.
  'agentAction',
  'agentReply',
  'agentAt',
  'agentMark',
]);
export const WISH_B15 = { groupPosts: uid('wish.groupPosts') };
// B15 slice 4: a listing post becomes a Sighting with no Property (#80), so the Sighting carries what the post said:
// type, area, size and how precisely it was placed. The fields live in src/fields, so sighting.object.ts stays.
export const SIGHTING_B15 = {
  propertyType: uid('sighting.propertyType'),
  area: uid('sighting.area'),
  sizeM2: uid('sighting.sizeM2'),
  locationPrecision: uid('sighting.locationPrecision'),
  groupPosts: uid('sighting.groupPosts'),
};
export const AREA_B15 = { sightings: uid('area.sightings') };
// B15 slice 5: a broker's group posts on its Office (Twenty's Company).
export const OFFICE_B15 = { groupPosts: uid('company.groupPosts') };
export const LOGIC_FUNCTION_B15 = {
  groupPostsIngest: uid('logicFunction.groupPostsIngest'),
  groupSort: uid('logicFunction.groupSort'),
  groupReply: uid('logicFunction.groupReply'),
  groupRepliesPause: uid('logicFunction.groupRepliesPause'),
};

// B8 splits (#73, #71): the split agreed with an office before a listing goes to it (one dated row per office
// and listing), a realtor's default share on their Person, and what we paid a partner office on each Deal.
// The other objects' sides live in their own field files.
export const LISTING_SHARE = objectIds('listingShare', [...DEFAULT, 'listing', 'office', 'sharePercent', 'sharedAt', 'notes']);

export const LISTING_B73 = { shares: uid('listing.shares') };
export const OFFICE_B73 = { listingShares: uid('company.listingShares') };
export const PERSON_B73 = { realtorSharePercent: uid('person.realtorSharePercent') };
export const DEAL_B73 = {
  partnerPaidAmount: uid('deal.partnerPaidAmount'),
  partnerOwedAmount: uid('deal.partnerOwedAmount'),
};

// B17 slice 4 (#101): one row per background job run (per record for a per-record trigger), the two routes of
// شغال دلوقتي on اليوم and its widget.
export const JOB_RUN = objectIds('jobRun', [
  ...DEFAULT,
  'module',
  'jobKey',
  'status',
  'step',
  'progress',
  'startedAt',
  'heartbeatAt',
  'finishedAt',
  'lastSuccessAt',
  'stopRequestedAt',
  'stopRequestedBy',
  'error',
  'runId',
]);
export const LOGIC_FUNCTION_B17 = {
  running: uid('logicFunction.running'),
  runningStop: uid('logicFunction.runningStop'),
  // Slice 5: صحة الأقسام and its kill switches.
  health: uid('logicFunction.health'),
  switchSet: uid('logicFunction.switchSet'),
};
export const RUNNING_NOW_FRONT_COMPONENT = uid('frontComponent.runningNow');

// B18 slice 1 (#90): the realtor line, POST /s/realtor-line (WhatsApp's webhook) and GET for its challenge.
export const LOGIC_FUNCTION_B18 = {
  realtorLine: uid('logicFunction.realtorLine'),
  realtorLineVerify: uid('logicFunction.realtorLineVerify'),
  // Slice 5: the nudge job.
  realtorNudge: uid('logicFunction.realtorNudge'),
};

// B17 slice 5 (#85): one row per kill switch a person flipped (no row means on), and صحة الأقسام on اليوم.
export const OPS_SWITCH = objectIds('opsSwitch', [...DEFAULT, 'module', 'switchKey', 'off', 'changedAt', 'changedBy', 'version']);
export const HEALTH_FRONT_COMPONENT = uid('frontComponent.health');

// B16 (#82): "مالك كلمنا", the command-menu quick-add that makes owner, property and listing in one save.
export const LOGIC_FUNCTION_B16 = {
  ownerCalled: uid('logicFunction.ownerCalled'),
  // Slice 5: what a person's stage still needs; one function per object whose change starts it.
  stageGaps: uid('logicFunction.stageGaps'),
  stageGapsWish: uid('logicFunction.stageGapsWish'),
  stageGapsListing: uid('logicFunction.stageGapsListing'),
};
export const OWNER_CALLED_FRONT_COMPONENT = uid('frontComponent.ownerCalled');
export const OWNER_CALLED_COMMAND_MENU_ITEM = uid('commandMenuItem.ownerCalled');

export const CALLER_LOOKUP = {
  route: uid('logicFunction.callerLookup'),
  component: uid('frontComponent.callerLookup'),
  command: uid('commandMenuItem.callerLookup'),
};

// #114: the موثّق badge, recomputed per listing edit, and per property edit for that property's listings (a function
// takes one database trigger).
export const LOGIC_FUNCTION_B114 = {
  listingTrust: uid('logicFunction.listingTrust'),
  listingTrustProperty: uid('logicFunction.listingTrustProperty'),
};

// #148: الاتصالات, one card per outside account (Meta business, the Vivia profile, the AI model).
export const LOGIC_FUNCTION_CONNECTIONS = {
  daily: uid('logicFunction.connectionsDaily'),
  status: uid('logicFunction.connections'),
  pageComments: uid('logicFunction.pageComments'),
  pageCommentsVerify: uid('logicFunction.pageCommentsVerify'),
  facebookReturn: uid('logicFunction.facebookReturn'),
  pageFeed: uid('logicFunction.connectionsPageFeed'),
  aiConnect: uid('logicFunction.connectionsAi'),
};
export const CONNECTIONS_FRONT_COMPONENT = uid('frontComponent.connections');
export const CONNECTIONS = {
  page: uid('pageLayout.connections'),
  tab: uid('pageLayout.connections.tab'),
};

// #82: every object the app defines, by name, so src/roles/access.ts must give each one a row per seat. Kept last:
// it reads every object above.
export const APP_OBJECTS = {
  area: AREA,
  property: PROPERTY,
  sighting: SIGHTING,
  listing: LISTING,
  wish: WISH,
  wishArea: WISH_AREA,
  match: MATCH,
  opsEvent: OPS_EVENT,
  decisionMark: DECISION_MARK,
  call: CALL,
  viewing: VIEWING,
  deal: DEAL,
  dealPayment: DEAL_PAYMENT,
  releasePlan: RELEASE_PLAN,
  shootDecision: SHOOT_DECISION,
  listingSeen: LISTING_SEEN,
  marketingCampaign: MARKETING_CAMPAIGN,
  media: MEDIA,
  post: POST,
  pageComment: PAGE_COMMENT,
  facebookConsent: FACEBOOK_CONSENT,
  postStat: POST_STAT,
  listingQuestion: LISTING_QUESTION,
  typeQuestion: TYPE_QUESTION,
  mediaSend: MEDIA_SEND,
  proposal: PROPOSAL,
  variable: VARIABLE,
  dealVariable: DEAL_VARIABLE,
  callVariable: CALL_VARIABLE,
  group: GROUP,
  groupPost: GROUP_POST,
  listingShare: LISTING_SHARE,
  jobRun: JOB_RUN,
  opsSwitch: OPS_SWITCH,
} as const;

// #82, #117: the app's roles for people (src/roles), assigned to people by alameen/dev/seed.mjs through these ids.
export const ROLE = {
  salesperson: uid('role.salesperson'),
  partner: uid('role.partner'),
  outsider: uid('role.outsider'),
};
