import { staleBefore } from 'src/jobs/freshness';
import { isViviaMedia, type MediaRow } from 'src/vivia/media';

// Is a listing complete enough for Vivia to answer from? One rule, used by the readiness job (which stores
// it on the listing as viviaReady and viviaMissing) and by buildViviaContext.

// The checklist, in display order; also the options of Listing.viviaMissing.
export const READINESS_ITEMS = [
  ['PROPERTY', 'ناقص العقار'],
  ['AREA', 'ناقص المنطقة'],
  ['PRICE', 'ناقص السعر'],
  ['SIZE', 'ناقص المساحة'],
  ['ROOMS', 'ناقص عدد الأوض'],
  ['FLOOR', 'ناقص الدور'],
  ['FINISHING', 'ناقص التشطيب'],
  ['PAPERS', 'ناقص حالة الورق'],
  ['FIVE_PHOTOS', 'ناقص ٥ صور عامة'],
  ['SHOT_LIVING_ROOM', 'ناقص صورة الريسبشن'],
  ['SHOT_KITCHEN', 'ناقص صورة المطبخ'],
  ['SHOT_BATH', 'ناقص صورة الحمام'],
  ['SHOT_VIEW', 'ناقص صورة الفيو'],
  ['SHOT_BUILDING', 'ناقص صورة العمارة'],
  ['EDITED_VIDEO', 'ناقص فيديو متعدل'],
  ['CONFIRMED', 'متأكدناش منه في آخر ٣٠ يوم'],
] as const;

export type ReadinessItem = (typeof READINESS_ITEMS)[number][0];
// progress is the share of the checklist that is done, 0..1 (Twenty stores a percentage that way).
export type Readiness = { ready: boolean; missing: ReadinessItem[]; progress: number };

export type ReadinessListing = {
  id: string;
  askingPrice: { amountMicros: number | string | null } | null;
  lastConfirmedAt: string;
};
export type ReadinessProperty = {
  area: object | null;
  sizeM2: number | null;
  rooms: number | null;
  floor: number | null;
  finishing: string | null;
  licenceStatus: string | null;
};

const REQUIRED_SHOTS = ['LIVING_ROOM', 'KITCHEN', 'BATH', 'VIEW', 'BUILDING'] as const;
const MIN_PHOTOS = 5;

// Photos and videos count only when Vivia could send them (isViviaMedia: on this listing, public, hashed,
// live, with a file, not a paper scan), so "ready" never promises a file she will not see.
// The context counts the media viviaQuery read (the oldest VIVIA_LIST_LIMIT, 200, public, hashed and live
// ones); the readiness job reads them all. They differ only past 200 such media on one listing.
export const readiness = (
  listing: ReadinessListing,
  property: ReadinessProperty | null,
  media: readonly MediaRow[],
  now: Date,
): Readiness => {
  const usable = media.filter((m) => isViviaMedia(m, listing.id));
  const photos = usable.filter((m) => m.kind === 'PHOTO');
  const price = listing.askingPrice?.amountMicros;

  const has: Record<ReadinessItem, boolean> = {
    PROPERTY: property !== null,
    AREA: property?.area != null,
    PRICE: price !== null && price !== undefined && Number(price) > 0,
    SIZE: property?.sizeM2 != null,
    ROOMS: property?.rooms != null,
    // 0 is the ground floor.
    FLOOR: property?.floor != null,
    FINISHING: property?.finishing != null,
    PAPERS: property?.licenceStatus != null,
    FIVE_PHOTOS: photos.length >= MIN_PHOTOS,
    ...(Object.fromEntries(REQUIRED_SHOTS.map((shot) => [`SHOT_${shot}`, photos.some((p) => p.shot === shot)])) as Record<
      `SHOT_${(typeof REQUIRED_SHOTS)[number]}`,
      boolean
    >),
    EDITED_VIDEO: usable.some((m) => m.kind === 'VIDEO' && (m.stage === 'EDITED' || m.stage === 'PUBLISHED')),
    // The freshness job's line: at 30 days a listing needs confirming.
    CONFIRMED: new Date(listing.lastConfirmedAt) > staleBefore(now),
  };
  const missing = READINESS_ITEMS.map(([item]) => item).filter((item) => !has[item]);

  return { ready: missing.length === 0, missing, progress: (READINESS_ITEMS.length - missing.length) / READINESS_ITEMS.length };
};
