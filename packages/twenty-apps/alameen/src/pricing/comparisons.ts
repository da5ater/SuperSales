import { DEAL, GROUP_POST, PROPERTY, SIGHTING } from 'src/ids';
import { egpAmount } from 'src/jobs/api';
import { saleEvidence } from 'src/pricing/range';
import { safeUrl } from 'src/pricing/display';
import {
  allowed, contractFields, homeFields, originalFields, quoteFields,
  type Api, type Contract, type Home, type Original, type Quote, type Sources,
} from 'src/pricing/read';
import { type ViewerAccess } from 'src/roles/viewer';

type RecordRow = { kind: 'sighting'; item: Quote; posts: Original[] | null } | { kind: 'deal'; item: Contract };
export type Group = {
  home: Home | null;
  rows: { record: RecordRow; exclusion: string | null }[];
  included: boolean;
};

const validPrice = (money: Quote['price']) => {
  const value = egpAmount(money);
  return value !== null && Number.isFinite(value) && value > 0;
};

const exclude = (subject: Home, home: Home | null, row: RecordRow, listingId: string) => {
  if (row.kind === 'deal' && row.item.listingId === listingId) return 'صفقة العرض نفسه';
  if (!home) return 'راجع ربط السجل بالعقار قبل المقارنة';
  if (home.id === subject.id) return 'نفس العقار';
  if (row.kind === 'sighting') {
    const q = row.item;
    if ((q.areaId && q.areaId !== home.areaId) || (q.propertyType && q.propertyType !== home.propertyType)
      || (q.sizeM2 && home.sizeM2 && q.sizeM2 !== home.sizeM2)) return 'بيانات الإعلان مختلفة عن العقار، راجع الربط';
    if (q.source === 'OUR_DEAL') return 'راجع الصفقة الأصلية، ده مش عقد';
    if (!['TOTAL', 'PER_M2', 'PER_QIRAT'].includes(q.priceUnit)) return 'وحدة السعر ناقصة';
    if (!validPrice(q.price)) return 'محتاجين سعر صحيح بالجنيه';
  } else {
    if (!['CLOSED', 'CONTRACT_SIGNED'].includes(row.item.stage)) return 'مفيش عقد ساري';
    if (!validPrice(row.item.soldPrice)) return 'قيمة العقد بالجنيه مش متاحة';
  }
  if (!subject.propertyType || !home.propertyType) return 'نوع العقار ناقص';
  if (subject.propertyType !== home.propertyType) return 'نوع عقار مختلف';
  if (!subject.finishing || !home.finishing) return 'التشطيب مش مسجّل';
  if (subject.finishing !== home.finishing) return 'التشطيب مختلف';
  if (!(subject.sizeM2 && subject.sizeM2 > 0 && home.sizeM2 && home.sizeM2 > 0)) return 'المساحة ناقصة';
  if (Math.abs(home.sizeM2 - subject.sizeM2) > subject.sizeM2 * 0.25) return 'فرق المساحة أكتر من ٢٥٪';
  return null;
};

export const readComparisons = async (api: Api, viewer: ViewerAccess, data: Sources, now = Date.now()) => {
  const { home, listing, area } = data;
  if (!home) return null;
  const homes = area ? await allowed(viewer, PROPERTY.object, () =>
    api.readWhereIn<Home>('properties', homeFields, 'areaId', [area.id])) : [];
  if (!homes) return null;
  const byId = new Map(homes.map((item) => [item.id, item]));
  byId.set(home.id, home);
  const ids = [...byId.keys()];
  const kind = `dealType: { eq: ${listing.dealType} }`;
  const [linked, partial, contracts] = await Promise.all([
    allowed(viewer, SIGHTING.object, () => api.readWhereIn<Quote>('sightings', quoteFields, 'propertyId', ids, kind)),
    area ? allowed(viewer, SIGHTING.object, () =>
      api.readWhereIn<Quote>('sightings', quoteFields, 'areaId', [area.id], `${kind} propertyId: { is: NULL }`)) : [],
    allowed(viewer, DEAL.object, () => api.readWhereIn<Contract>('deals', contractFields, 'propertyId', ids, kind)),
  ]);
  if (!linked && !contracts && !data.deals && !partial?.length) {
    return { restricted: true, groups: [], unavailable: true } as const;
  }
  const quotes = [...new Map([...(linked ?? []), ...(partial ?? [])].map((q) => [q.id, q])).values()];
  const homesByPost = new Map<string, Set<string>>();
  for (const q of quotes) {
    const url = safeUrl(q.postUrl?.primaryLinkUrl);
    if (!url || !q.propertyId) continue;
    const properties = homesByPost.get(url) ?? new Set<string>();
    properties.add(q.propertyId);
    homesByPost.set(url, properties);
  }
  const originals = await allowed(viewer, GROUP_POST.object, () =>
    api.readWhereIn<Original>('groupPosts', originalFields, 'sightingId', quotes.filter((q) => q.source === 'FACEBOOK_GROUP').map((q) => q.id)));
  const groups = new Map<string, Group>();
  const add = (record: RecordRow) => {
    const { propertyId, id } = record.item;
    const property = propertyId ? byId.get(propertyId) ?? null : null;
    const key = property?.id ?? `${record.kind}:${id}`;
    const group: Group = groups.get(key) ?? { home: property, rows: [], included: false };
    const url = record.kind === 'sighting' && safeUrl(record.item.postUrl?.primaryLinkUrl);
    const exclusion = url && (homesByPost.get(url)?.size ?? 0) > 1
      ? 'نفس رابط الإعلان مربوط بأكتر من عقار، راجع الربط'
      : exclude(home, property, record, listing.id);
    group.rows.push({ record, exclusion });
    if (!exclusion) group.included = true;
    groups.set(key, group);
  };
  for (const item of quotes) {
    add({ kind: 'sighting', item, posts: originals?.filter((post) => post.sightingId === item.id) ?? null });
  }
  const deals = new Map([...(contracts ?? []), ...(data.deals ?? [])].map((deal) => [deal.id, deal]));
  for (const item of deals.values()) add({ kind: 'deal', item });
  const all = [...groups.values()];
  const restricted = !linked || !partial || !contracts || !data.deals;
  const valuation = area && !restricted && listing.dealType === 'SALE' && viewer.canReadField(PROPERTY.object, PROPERTY.field.marketEstimate)
    ? saleEvidence(all, home.sizeM2 ?? 0, now) : null;
  return {
    unavailable: false as const,
    groups: all,
    canReviewDeals: contracts !== null,
    located: Boolean(area),
    restricted, valuation,
    records: quotes.length + deals.size,
    subject: groups.get(home.id)?.rows.length ?? 0,
    distinct: all.filter((group) => group.home).length,
    comparable: all.filter((group) => group.included).length,
  };
};

export type Comparisons = NonNullable<Awaited<ReturnType<typeof readComparisons>>>;
