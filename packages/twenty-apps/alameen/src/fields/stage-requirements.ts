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
  ['BOOKED_AT', 'ناقص المعاد المحجوز'],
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

// What a person's wishes say: the status and the biggest budget of each, from Wish.buyer.
export type StageWish = { status: string | null; budgetMax: { amountMicros: number | string | null } | null };

// The person's facts a requirement is checked against. wishes and listingCount come from the Wish.buyer and
// Listing.owner relations, which the job reads for the chunk.
export type StagePerson = {
  buyerStage: string | null;
  sellerStage: string | null;
  phones: { primaryPhoneNumber?: string | null } | null;
  leadSource: string | null;
  moneyReadiness: string | null;
  bookedAt: string | null;
  viewingMode: string | null;
  lostReason: string | null;
  wishes: readonly StageWish[];
  listingCount: number;
};

// priceWanted is the seller's asking price and hidden from the salesperson seat, so a buyer's budget is read from
// the wishes: one that is still being looked for with a budget above zero. A wish counts as a request while it is
// ACTIVE or PAUSED; FOUND (the buyer found one) and DROPPED close it.
const OPEN_WISH = new Set(['ACTIVE', 'PAUSED']);

const HAS: Record<StageItem, (person: StagePerson) => boolean> = {
  PHONE: (p) => Boolean(p.phones?.primaryPhoneNumber?.trim()),
  LEAD_SOURCE: (p) => Boolean(p.leadSource),
  BUDGET: (p) => p.wishes.some((w) => w.status === 'ACTIVE' && Number(w.budgetMax?.amountMicros ?? 0) > 0),
  MONEY_READINESS: (p) => Boolean(p.moneyReadiness),
  WISH: (p) => p.wishes.some((w) => OPEN_WISH.has(w.status ?? '')),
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
