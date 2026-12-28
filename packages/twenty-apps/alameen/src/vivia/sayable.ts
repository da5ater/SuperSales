import { LISTING, LISTING_B65, LISTING_B73, LISTING_B9, LISTING_B99, LISTING_QUESTION, MEDIA, MEDIA_B99, POST, POST_B11, POST_B99, PROPERTY, PROPERTY_B9 } from 'src/ids';

// What Vivia may say, field by field, for every object her context reads. Each registry is keyed by every
// field of its object (the type fails on a key added to ids.ts without a class; the manifest test fails on a
// field declared without an ids.ts key), and context.ts copies by this allowlist only.
//
// SAYABLE   copied into her context as is.
// PRIVATE   never read for her and never copied.
// NESTED    a relation whose rows have their own registry and rules in context.ts.
// { say }   a composite field; `say` is its GraphQL selection, and only its keys are copied.
// { pick }  a relation: only these fields of the linked record are copied.
// { gate }  private, read (as the column `gate`) only to decide which rows she may see; never copied.
export type Sayability =
  | 'SAYABLE'
  | 'PRIVATE'
  | 'NESTED'
  | { readonly say: string }
  | { readonly pick: readonly string[] }
  | { readonly gate: string };

const MONEY = { say: '{ amountMicros currencyCode }' } as const;
const LINKS = { say: '{ primaryLinkUrl primaryLinkLabel secondaryLinks { url label } }' } as const;
// No url: a file's url carries a signed token that expires; whoever sends the file asks for a fresh link.
const FILE = { say: '{ fileId label extension }' } as const;

type Registry<Ids extends { field: object }> = Readonly<Record<keyof Ids['field'], Sayability>>;

// Mohamed, 2026-12-09: "every info we have she should be able to say it". Private are only the price floor
// and our margin and plan, the owner and who else holds title, other offices listing the flat, our
// estimates, free-text notes, who typed a record, and the media fingerprints and caches.
export const LISTING_SAYABILITY = {
  name: 'SAYABLE',
  createdAt: 'SAYABLE',
  updatedAt: 'SAYABLE',
  deletedAt: 'SAYABLE',
  createdBy: 'PRIVATE',
  updatedBy: 'PRIVATE',
  property: 'NESTED',
  owner: 'PRIVATE',
  status: 'SAYABLE',
  lastConfirmedAt: 'SAYABLE',
  listedAt: 'SAYABLE',
  askingPrice: MONEY,
  bottomPrice: 'PRIVATE',
  priceDropPlan: 'PRIVATE',
  downPaymentPercent: 'SAYABLE',
  installmentYears: 'SAYABLE',
  negotiable: 'SAYABLE',
  bumpFrequency: 'SAYABLE',
  dealType: 'SAYABLE',
  netPriceToSeller: 'PRIVATE',
  feePaperSignedAt: 'PRIVATE',
  askingGapPercent: 'PRIVATE',
  // Buyers' wishes this listing matched (B6a): who wants what, at which budget.
  matches: 'PRIVATE',
  // The command center's log of who changed what (B17): ours, not something to tell a buyer.
  opsEvents: 'PRIVATE',
  // Who brought us the listing (B6b): a realtor or a contact of ours, never something to tell a buyer.
  sourcedBy: 'PRIVATE',
  deals: 'PRIVATE',
  // #114: the موثّق badge's raw parts. A visit date is no badge until Mohamed approves that visit, and trustedUntil
  // may already be past, so saying either would contradict the badge; a derived "badged now" is a later slice. The
  // photo and the approval are the office's own proof.
  visitedAt: 'PRIVATE',
  trustedUntil: 'PRIVATE',
  visitPhoto: 'PRIVATE',
  visitApprovedAt: 'PRIVATE',
  visitApprovedFor: 'PRIVATE',
  viewings: 'PRIVATE',
  // Which of our users opened the listing (B17): internal, never something to tell a buyer.
  seenBy: 'PRIVATE',
  marketingCampaigns: 'PRIVATE',
  // Which buyers we proposed the listing to and what they said (#65): other buyers' business.
  proposals: 'PRIVATE',
  // Which offices we shared the listing with and their split (#73): office business, never for a buyer.
  shares: 'PRIVATE',
  media: 'NESTED',
  posts: 'NESTED',
  questions: 'NESTED',
  // Not secret, but a stored copy of readiness(): the context carries the one it computes, so she never
  // holds two answers that can disagree.
  limitedReplies: 'PRIVATE',
  viviaCheckedAt: 'PRIVATE',
  viviaReady: 'PRIVATE',
  viviaMissing: 'PRIVATE',
  viviaProgress: 'PRIVATE',
  // The brother's drop zone (#99): files on their way to becoming media, emptied within seconds.
  postUpload: 'PRIVATE',
} as const satisfies Registry<{ field: typeof LISTING.field & typeof LISTING_B9 & typeof LISTING_B99 & typeof LISTING_B65 & typeof LISTING_B73 }>;

export const PROPERTY_SAYABILITY = {
  name: 'SAYABLE',
  createdAt: 'SAYABLE',
  updatedAt: 'SAYABLE',
  deletedAt: 'SAYABLE',
  createdBy: 'PRIVATE',
  updatedBy: 'PRIVATE',
  propertyType: 'SAYABLE',
  area: { pick: ['name'] },
  street: 'SAYABLE',
  onMainStreet: 'SAYABLE',
  isCorner: 'SAYABLE',
  sizeM2: 'SAYABLE',
  rooms: 'SAYABLE',
  receptionLayout: 'SAYABLE',
  floor: 'SAYABLE',
  frontage: { gate: 'frontage' },
  permittedUse: { gate: 'permittedUse' },
  irrigation: { gate: 'irrigation' },
  roadAccess: { gate: 'roadAccess' },
  isTopFloor: 'SAYABLE',
  landShareM2: 'SAYABLE',
  views: 'SAYABLE',
  licenceStatus: 'SAYABLE',
  titleHolder: 'PRIVATE',
  coOwners: 'PRIVATE',
  finishing: 'SAYABLE',
  isNewTower: 'SAYABLE',
  lift: 'SAYABLE',
  ownersAssociation: 'SAYABLE',
  hasElectricityMeter: 'SAYABLE',
  hasWaterMeter: 'SAYABLE',
  hasGasMeter: 'SAYABLE',
  readyToMoveIn: 'SAYABLE',
  furnishing: 'SAYABLE',
  monthlyRent: MONEY,
  immediateHandover: 'SAYABLE',
  purpose: 'SAYABLE',
  notes: 'PRIVATE',
  papersCheckedAt: 'SAYABLE',
  papersCheckedBy: 'SAYABLE',
  papersSeen: 'SAYABLE',
  latitude: 'SAYABLE',
  longitude: 'SAYABLE',
  marketStatus: 'PRIVATE',
  ourEstimate: 'PRIVATE',
  ourEstimateAt: 'PRIVATE',
  marketEstimate: 'PRIVATE',
  sightings: 'PRIVATE',
  listings: 'PRIVATE',
  opsEvents: 'PRIVATE',
  deals: 'PRIVATE',
  viewings: 'PRIVATE',
  // The flat's library (papers, raw clips): Vivia sends only what is on the listing.
  media: 'PRIVATE',
} as const satisfies Registry<{ field: typeof PROPERTY.field & typeof PROPERTY_B9 }>;

export const MEDIA_SAYABILITY = {
  name: 'SAYABLE',
  createdAt: 'SAYABLE',
  updatedAt: 'SAYABLE',
  deletedAt: { gate: 'deletedAt' },
  createdBy: 'PRIVATE',
  updatedBy: 'PRIVATE',
  file: FILE,
  kind: 'SAYABLE',
  stage: 'SAYABLE',
  shot: 'SAYABLE',
  sortOrder: 'SAYABLE',
  durationSeconds: 'SAYABLE',
  visibility: 'SAYABLE',
  descriptionAr: 'SAYABLE',
  checksum: { gate: 'checksum' },
  whatsappMediaId: 'PRIVATE',
  whatsappMediaExpiresAt: 'PRIVATE',
  property: 'PRIVATE',
  listing: { gate: 'listingId' },
  sends: 'PRIVATE',
  thumbnail: FILE,
  widthPx: 'SAYABLE',
  heightPx: 'SAYABLE',
  // Which of our posts used it, and the brother's export problems (#99): ours.
  post: 'PRIVATE',
  specIssues: 'PRIVATE',
} as const satisfies Registry<{ field: typeof MEDIA.field & typeof MEDIA_B99 }>;

export const POST_SAYABILITY = {
  name: 'SAYABLE',
  createdAt: 'SAYABLE',
  updatedAt: 'SAYABLE',
  deletedAt: 'SAYABLE',
  createdBy: 'PRIVATE',
  updatedBy: 'PRIVATE',
  listing: 'PRIVATE',
  channel: 'SAYABLE',
  postType: 'SAYABLE',
  url: LINKS,
  externalPostId: 'SAYABLE',
  postedAt: 'SAYABLE',
  caption: 'SAYABLE',
  ctaKeyword: 'SAYABLE',
  // Our reach and reply numbers.
  stats: 'PRIVATE',
  // A draft is not a post yet (#99): she sees only published ones, and never why a publish failed.
  status: { gate: 'status' },
  publishError: 'PRIVATE',
  publishStartedAt: 'PRIVATE',
  media: 'PRIVATE',
  // Who came from it: our leads.
  leads: 'PRIVATE',
} as const satisfies Registry<{ field: typeof POST.field & typeof POST_B99 & typeof POST_B11 }>;

export const LISTING_QUESTION_SAYABILITY = {
  name: 'PRIVATE',
  createdAt: 'PRIVATE',
  updatedAt: 'PRIVATE',
  deletedAt: 'PRIVATE',
  createdBy: 'PRIVATE',
  updatedBy: 'PRIVATE',
  listing: { gate: 'listingId' },
  question: { gate: 'question' },
  answer: { gate: 'answer' },
  answerApproval: { gate: 'answerApproval' },
  reviewState: 'PRIVATE',
  askedAt: 'PRIVATE',
  askedBy: 'PRIVATE',
} as const satisfies Registry<typeof LISTING_QUESTION>;

// Each registry by the object it classifies, for the manifest test.
export const SAYABILITY_BY_OBJECT: Readonly<Record<string, Readonly<Record<string, Sayability>>>> = {
  [LISTING.object]: LISTING_SAYABILITY,
  [PROPERTY.object]: PROPERTY_SAYABILITY,
  [MEDIA.object]: MEDIA_SAYABILITY,
  [POST.object]: POST_SAYABILITY,
  [LISTING_QUESTION.object]: LISTING_QUESTION_SAYABILITY,
};
