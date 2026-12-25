import { knownType, missingTypeFacts, needsFinishing, typeFacts } from 'src/fields/type-facts';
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
  ['FRONTAGE', 'ناقص عرض واجهة المحل'],
  ['PERMITTED_USE', 'ناقص النشاط المسموح'],
  ['IRRIGATION', 'ناقص طريقة الري'],
  ['ROAD_ACCESS', 'ناقص وصف الطريق للأرض'],
  ['PROPERTY_TYPE', 'ناقص نوع العقار'],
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
  propertyType?: string | null;
  frontage?: string | null;
  permittedUse?: string | null;
  irrigation?: string | null;
  roadAccess?: string | null;
  area: object | null;
  sizeM2: number | null;
  rooms: number | null;
  floor: number | null;
  finishing: string | null;
  licenceStatus: string | null;
};

export const readinessItems = (type?: string | null, linked = type !== undefined) => {
  const needsType = linked && !knownType(type);
  const facts = typeFacts(type);
  return READINESS_ITEMS.map(([item]) => item).filter((item) => {
    switch (item) {
      case 'PROPERTY': return !needsType;
      case 'PROPERTY_TYPE': return needsType;
      case 'FLOOR': return facts.includes('floor');
      case 'ROOMS':
      case 'SHOT_LIVING_ROOM':
      case 'SHOT_KITCHEN':
      case 'SHOT_BATH': return facts.includes('rooms');
      case 'FRONTAGE': return facts.includes('frontage');
      case 'PERMITTED_USE': return facts.includes('permittedUse');
      case 'IRRIGATION': return facts.includes('irrigation');
      case 'ROAD_ACCESS': return facts.includes('roadAccess');
      case 'FINISHING': return needsFinishing(type);
      case 'SHOT_BUILDING': return knownType(type) && type !== 'AGRICULTURAL_LAND' && type !== 'BUILDING_LAND';
      default: return true;
    }
  });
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

  const applicable = readinessItems(property?.propertyType, property !== null);
  const unresolved = missingTypeFacts(property?.propertyType, property ?? {});
  const has: Record<ReadinessItem, boolean> = {
    PROPERTY: property !== null,
    PROPERTY_TYPE: knownType(property?.propertyType),
    AREA: property?.area != null,
    PRICE: price !== null && price !== undefined && Number(price) > 0,
    SIZE: property?.sizeM2 != null,
    ROOMS: !unresolved.includes('rooms'),
    FLOOR: !unresolved.includes('floor'),
    FRONTAGE: !unresolved.includes('frontage'),
    PERMITTED_USE: !unresolved.includes('permittedUse'),
    IRRIGATION: !unresolved.includes('irrigation'),
    ROAD_ACCESS: !unresolved.includes('roadAccess'),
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
  const missing = applicable.filter((item) => !has[item]);

  return { ready: missing.length === 0, missing, progress: (applicable.length - missing.length) / applicable.length };
};
