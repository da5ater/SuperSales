import { BUYER_STAGES, SELLER_STAGES } from 'src/fields/person-stages';

// What a lead's stage still needs filled in (B16 slice 5). Plain data and one pure function, so the job, a route
// and a front component read the same rule (twenty-sdk/define is stubbed in their bundles).

// [key, Arabic label], in display order; also the options of Person.stageMissing.
export const STAGE_ITEMS = [
  ['PHONE', 'ناقص التليفون'],
  ['LEAD_SOURCE', 'ناقص جه منين'],
  ['BUDGET', 'ناقص الميزانية'],
  ['MONEY_READINESS', 'ناقص جاهزية الفلوس'],
  ['WISH', 'ناقص طلب (عايز إيه)'],
  ['BOOKED_AT', 'ناقص معاد المكالمة'],
  ['VIEWING_MODE', 'ناقص طريقة المعاينة'],
  ['LISTING', 'ناقص عرض'],
  ['LOST_REASON', 'ناقص سبب الضياع'],
] as const;

export type StageItem = (typeof STAGE_ITEMS)[number][0];
export type BuyerStage = (typeof BUYER_STAGES)[number][0];
export type SellerStage = (typeof SELLER_STAGES)[number][0];

const BUYER_BASE: readonly StageItem[] = ['PHONE', 'LEAD_SOURCE', 'BUDGET', 'MONEY_READINESS', 'WISH'];
const SELLER_BASE: readonly StageItem[] = ['PHONE', 'LEAD_SOURCE', 'LISTING'];

// Exhaustive over both stage lists: a stage added to person-stages.ts and not listed here fails the typecheck.
export const STAGE_REQUIRES: {
  buyer: Record<BuyerStage, readonly StageItem[]>;
  seller: Record<SellerStage, readonly StageItem[]>;
} = {
  buyer: {
    STARTED: ['PHONE'],
    QUALIFIED: BUYER_BASE,
    CALL_BOOKED: [...BUYER_BASE, 'BOOKED_AT'],
    CALL: BUYER_BASE,
    FEE_AGREED: BUYER_BASE,
    VIEWING: [...BUYER_BASE, 'VIEWING_MODE'],
    DEAL: BUYER_BASE,
    LOST: ['LOST_REASON'],
  },
  seller: {
    STARTED: ['PHONE'],
    QUALIFIED: SELLER_BASE,
    CALL: SELLER_BASE,
    SHOOT_BOOKED: [...SELLER_BASE, 'BOOKED_AT'],
    LISTED: SELLER_BASE,
    LOST: ['LOST_REASON'],
  },
};

// The person's facts a requirement is checked against. wishCount and listingCount come from the Wish.buyer
// and Listing.owner relations, which the job reads for the chunk.
export type StagePerson = {
  buyerStage: string | null;
  sellerStage: string | null;
  phones: { primaryPhoneNumber?: string | null } | null;
  leadSource: string | null;
  priceWanted: { amountMicros: number | string | null } | null;
  moneyReadiness: string | null;
  bookedAt: string | null;
  viewingMode: string | null;
  lostReason: string | null;
  wishCount: number;
  listingCount: number;
};

const HAS: Record<StageItem, (person: StagePerson) => boolean> = {
  PHONE: (p) => Boolean(p.phones?.primaryPhoneNumber?.trim()),
  LEAD_SOURCE: (p) => Boolean(p.leadSource),
  BUDGET: (p) => Number(p.priceWanted?.amountMicros ?? 0) > 0,
  MONEY_READINESS: (p) => Boolean(p.moneyReadiness),
  WISH: (p) => p.wishCount >= 1,
  BOOKED_AT: (p) => Boolean(p.bookedAt),
  VIEWING_MODE: (p) => Boolean(p.viewingMode),
  LISTING: (p) => p.listingCount >= 1,
  LOST_REASON: (p) => Boolean(p.lostReason),
};

const requiredOf = (table: Record<string, readonly StageItem[]>, stage: string | null): readonly StageItem[] =>
  stage ? (table[stage] ?? []) : [];

// What the person's stages still need, in STAGE_ITEMS order without duplicates: the union over the buyer and the
// seller stage (a person may hold both, or neither). Empty means nothing is missing.
export const stageMissing = (person: StagePerson): StageItem[] => {
  const required = new Set([...requiredOf(STAGE_REQUIRES.buyer, person.buyerStage), ...requiredOf(STAGE_REQUIRES.seller, person.sellerStage)]);
  return STAGE_ITEMS.map(([item]) => item).filter((item) => required.has(item) && !HAS[item](person));
};
