// The realtor line's only reads (B18, #90). Who sees what is decided here, on the server: a listing's owner only
// for the realtor who brought it, a wish never with its buyer, and no free text (names, notes) at all. Every
// filter literal is fixed or made of ids we read ourselves; the question's words are matched in code.
import { type createApi, egpAmount, type Money } from 'src/jobs/api';
import { type DealType, type Ask, type AreaRef } from 'src/realtor-line/ask';
import { type Realtor } from 'src/realtor-line/realtor';
import { normalize } from 'src/groups/rules';
import { type PropertyType } from 'src/groups/sort';
import { PROPERTY_TYPES } from 'src/fields/property-types';
import { isTrusted } from 'src/trust/badge';

export type ReadApi = Pick<ReturnType<typeof createApi>, 'readAll' | 'readWhereIn'>;

export const ANSWER_ROWS = 5;
// The audit event names the records an answer used; a busy street's price check is capped there.
export const MAX_RECORD_IDS = 50;
const MONEY = '{ amountMicros currencyCode }';

// The selections, checked by tools.spec: no owner outside OWNER_FIELDS, no buyer, notes, record names or private
// prices anywhere.
export const AREA_FIELDS = `id name medianPricePerM2 ${MONEY}`;
export const LISTING_FIELDS = `id dealType askingPrice ${MONEY} sourcedById lastConfirmedAt trustedUntil property { propertyType areaId sizeM2 rooms street }`;
export const OWNER_FIELDS = 'id sourcedById owner { name { firstName lastName } phones { primaryPhoneNumber primaryPhoneCallingCode } }';
export const WISH_FIELDS = `id status dealType propertyTypes budgetMin ${MONEY} budgetMax ${MONEY} wishAreas(first: 50) { edges { node { areaId } } }`;
export const MY_LISTING_FIELDS = 'id status listedAt property { propertyType areaId sizeM2 }';

export type Area = AreaRef & { medianPerM2: number | null };
export type ToolContext = { api: ReadApi; realtor: Realtor; areas: readonly Area[]; appUrl: string | null; now: Date };

export type ListingCard = {
  id: string;
  name: string;
  area: string | null;
  price: number | null;
  sizeM2: number | null;
  rooms: number | null;
  link: string | null;
  owner: { name: string; phone: string | null } | null;
  // The موثّق badge (#114) while it holds, with the owner's last confirmation (ISO), the date the line says.
  trusted: { confirmedAt: string } | null;
};
export type WishCard = { id: string; dealType: DealType | null; propertyTypes: PropertyType[]; areas: string[]; budgetMin: number | null; budgetMax: number | null };
export type PriceAnswer = {
  basis: 'street' | 'area' | 'none';
  perM2Low: number | null;
  perM2Mid: number | null;
  perM2High: number | null;
  samples: number;
  confidence: 'low' | 'medium' | 'high';
};
export type MyListing = { id: string; name: string; status: string; daysOnMarket: number; views: number; viewings: number; questions: number; link: string | null };

export type ToolResult =
  | { tool: 'searchListings'; rows: ListingCard[]; total: number; recordIds: string[] }
  | { tool: 'searchWishes'; rows: WishCard[]; total: number; recordIds: string[] }
  | { tool: 'priceCheck'; rows: PriceAnswer[]; total: number; recordIds: string[] }
  | { tool: 'myListings'; rows: MyListing[]; total: number; recordIds: string[] };
export type ToolName = ToolResult['tool'];

type Property = { propertyType: PropertyType | null; areaId: string | null; sizeM2: number | null; rooms?: number | null; street?: string | null } | null;
type Listing = {
  id: string;
  dealType: DealType | null;
  askingPrice: Money;
  sourcedById: string | null;
  lastConfirmedAt: string | null;
  trustedUntil: string | null;
  property: Property;
};

export const TYPE_LABEL = new Map<string, string>(PROPERTY_TYPES.map(([key, label]) => [key, label]));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const areaName = (ctx: ToolContext, id: string | null | undefined) => ctx.areas.find((area) => area.id === id)?.name ?? null;
const link = (ctx: ToolContext, id: string) => (ctx.appUrl ? `${ctx.appUrl}/object/listing/${id}` : null);

// A card's name is built here from typed fields, never a record's own name.
export const cardName = (ctx: ToolContext, property: Property) =>
  [TYPE_LABEL.get(property?.propertyType ?? '') ?? 'عقار', areaName(ctx, property?.areaId), property?.sizeM2 ? `${property.sizeM2} م²` : null]
    .filter(Boolean)
    .join(' · ');

const openListings = (ctx: ToolContext) => ctx.api.readAll<Listing>('listings', LISTING_FIELDS, '{ status: { eq: AVAILABLE } }');

// Badged (موثّق) listings first, then the cheapest: a realtor quotes a listing we have checked before one we have not.
export const searchListings = async (ctx: ToolContext, ask: Extract<Ask, { kind: 'listings' }>): Promise<ToolResult> => {
  const fits = (await openListings(ctx))
    .map((listing) => ({ listing, price: egpAmount(listing.askingPrice), trusted: isTrusted(listing.trustedUntil, ctx.now) }))
    .filter(({ listing: { dealType, property }, price }) => {
      if (ask.dealType && dealType !== ask.dealType) return false;
      if (ask.propertyTypes.length && !ask.propertyTypes.includes(property?.propertyType as PropertyType)) return false;
      if (ask.areaIds.length && !ask.areaIds.includes(property?.areaId ?? '')) return false;
      if (ask.rooms !== null && property?.rooms !== ask.rooms) return false;
      if (ask.priceMax !== null && (price === null || price > ask.priceMax)) return false;
      return !(ask.priceMin !== null && (price === null || price < ask.priceMin));
    })
    .sort((a, b) => Number(b.trusted) - Number(a.trusted) || (a.price ?? Infinity) - (b.price ?? Infinity));
  const shown = fits.slice(0, ANSWER_ROWS);

  // The owner is read only for the asker's own listings, in its own query guarded on who brought them.
  const me = ctx.realtor.personId;
  const own = UUID.test(me) ? shown.filter(({ listing }) => listing.sourcedById === me).map(({ listing }) => listing.id) : [];
  type Owned = { id: string; sourcedById: string | null; owner: { name: { firstName: string | null; lastName: string | null } | null; phones: { primaryPhoneNumber: string | null; primaryPhoneCallingCode: string | null } | null } | null };
  const owners = own.length ? await ctx.api.readWhereIn<Owned>('listings', OWNER_FIELDS, 'id', own, `sourcedById: { eq: ${JSON.stringify(me)} }`) : [];
  const ownerOf = (id: string) => {
    const row = owners.find((owned) => owned.id === id && owned.sourcedById === me);
    if (!row?.owner) return null;
    const phone = row.owner.phones?.primaryPhoneNumber ? `${row.owner.phones.primaryPhoneCallingCode ?? ''}${row.owner.phones.primaryPhoneNumber}` : null;
    return { name: `${row.owner.name?.firstName ?? ''} ${row.owner.name?.lastName ?? ''}`.trim(), phone };
  };

  const rows = shown.map(({ listing, price, trusted }) => ({
    id: listing.id,
    name: cardName(ctx, listing.property),
    area: areaName(ctx, listing.property?.areaId),
    price,
    sizeM2: listing.property?.sizeM2 ?? null,
    rooms: listing.property?.rooms ?? null,
    link: link(ctx, listing.id),
    owner: ownerOf(listing.id),
    trusted: trusted && listing.lastConfirmedAt ? { confirmedAt: listing.lastConfirmedAt } : null,
  }));
  return { tool: 'searchListings', rows, total: fits.length, recordIds: rows.map((row) => row.id) };
};

type Wish = { id: string; dealType: DealType | null; propertyTypes: PropertyType[] | null; budgetMin: Money; budgetMax: Money; wishAreas: { edges: { node: { areaId: string | null } }[] } };

export const searchWishes = async (ctx: ToolContext, ask: Extract<Ask, { kind: 'wishes' }>): Promise<ToolResult> => {
  const fits = (await ctx.api.readAll<Wish>('wishes', WISH_FIELDS, '{ status: { eq: ACTIVE } }'))
    .map((wish) => ({ wish, areaIds: wish.wishAreas.edges.flatMap((edge) => (edge.node.areaId ? [edge.node.areaId] : [])) }))
    .filter(({ wish, areaIds }) => {
      if (ask.dealType && wish.dealType !== ask.dealType) return false;
      if (ask.propertyTypes.length && !(wish.propertyTypes ?? []).some((type) => ask.propertyTypes.includes(type))) return false;
      return !ask.areaIds.length || areaIds.some((id) => ask.areaIds.includes(id));
    });
  const rows = fits.slice(0, ANSWER_ROWS).map(({ wish, areaIds }) => ({
    id: wish.id,
    dealType: wish.dealType,
    propertyTypes: wish.propertyTypes ?? [],
    areas: areaIds.flatMap((id) => areaName(ctx, id) ?? []),
    budgetMin: egpAmount(wish.budgetMin),
    budgetMax: egpAmount(wish.budgetMax),
  }));
  return { tool: 'searchWishes', rows, total: fits.length, recordIds: rows.map((row) => row.id) };
};

// One spelling of a street: no ال, no spaces, the letter variants as normalize() makes them.
export const streetKey = (street: string) =>
  normalize(street)
    .replace(/(^|\s)شارع(\s|$)/g, ' ')
    .replace(/(^|\s)ال/g, '$1')
    .replace(/\s+/g, '');

const quantile = (sorted: readonly number[], q: number) => {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return Math.round(sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low));
};

export const priceCheck = async (ctx: ToolContext, ask: Extract<Ask, { kind: 'price' }>): Promise<ToolResult> => {
  const wanted = ask.street ? streetKey(ask.street) : '';
  const onStreet = wanted
    ? (await openListings(ctx)).filter((listing) => listing.dealType === 'SALE' && streetKey(listing.property?.street ?? '').includes(wanted))
    : [];
  const priced = onStreet.flatMap((listing) => {
    const price = egpAmount(listing.askingPrice);
    const size = listing.property?.sizeM2 ?? 0;
    return price !== null && size > 0 ? [{ id: listing.id, perM2: price / size }] : [];
  });
  if (priced.length >= 3) {
    const sorted = priced.map((p) => p.perM2).sort((a, b) => a - b);
    const confidence = priced.length >= 10 ? 'high' : priced.length >= 5 ? 'medium' : 'low';
    const row: PriceAnswer = { basis: 'street', perM2Low: quantile(sorted, 0.25), perM2Mid: quantile(sorted, 0.5), perM2High: quantile(sorted, 0.75), samples: priced.length, confidence };
    return { tool: 'priceCheck', rows: [row], total: 1, recordIds: priced.slice(0, MAX_RECORD_IDS).map((p) => p.id) };
  }
  // Too few on the street: the area's nightly median, the asked area first, else the street's own.
  const areaIds = [...ask.areaIds, ...onStreet.flatMap((listing) => listing.property?.areaId ?? [])];
  const area = areaIds.map((id) => ctx.areas.find((a) => a.id === id)).find((a) => a?.medianPerM2);
  const row: PriceAnswer = area
    ? { basis: 'area', perM2Low: null, perM2Mid: Math.round(area.medianPerM2!), perM2High: null, samples: 0, confidence: 'low' }
    : { basis: 'none', perM2Low: null, perM2Mid: null, perM2High: null, samples: 0, confidence: 'low' };
  return { tool: 'priceCheck', rows: [row], total: 1, recordIds: area ? [area.id] : [] };
};

const STATUS_LABEL: Record<string, string> = { AVAILABLE: 'متاح', RESERVED: 'محجوز', SOLD: 'اتباع', WITHDRAWN: 'اتسحب', UNCONFIRMED: 'محتاج تأكيد' };
const cairoDay = (date: Date) => Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(date));
export const calendarDaysSince = (from: Date, now: Date) => Math.max(0, Math.round((cairoDay(now) - cairoDay(from)) / 86_400_000));

type Mine = { id: string; status: string; listedAt: string; property: Property };

export const myListings = async (ctx: ToolContext): Promise<ToolResult> => {
  const me = ctx.realtor.personId;
  if (!UUID.test(me)) return { tool: 'myListings', rows: [], total: 0, recordIds: [] };
  const mine = (await ctx.api.readAll<Mine>('listings', MY_LISTING_FIELDS, `{ sourcedById: { eq: ${JSON.stringify(me)} } }`)).sort(
    (a, b) => Date.parse(b.listedAt) - Date.parse(a.listedAt),
  );
  const shown = mine.slice(0, ANSWER_ROWS);
  const ids = shown.map((listing) => listing.id);
  const count = async (plural: string) => {
    const rows = ids.length ? await ctx.api.readWhereIn<{ listingId: string }>(plural, 'listingId', 'listingId', ids) : [];
    return (id: string) => rows.filter((row) => row.listingId === id).length;
  };
  const [views, viewings, questions] = await Promise.all([count('listingSeens'), count('viewings'), count('listingQuestions')]);
  const rows = shown.map((listing) => ({
    id: listing.id,
    name: cardName(ctx, listing.property),
    status: STATUS_LABEL[listing.status] ?? listing.status,
    daysOnMarket: calendarDaysSince(new Date(listing.listedAt), ctx.now),
    views: views(listing.id),
    viewings: viewings(listing.id),
    questions: questions(listing.id),
    link: link(ctx, listing.id),
  }));
  return { tool: 'myListings', rows, total: mine.length, recordIds: ids };
};

// The one tool an ask runs; null for a question none of them answers.
export const runTool = (ctx: ToolContext, ask: Ask): Promise<ToolResult> | null => {
  if (ask.kind === 'listings') return searchListings(ctx, ask);
  if (ask.kind === 'wishes') return searchWishes(ctx, ask);
  if (ask.kind === 'price') return priceCheck(ctx, ask);
  if (ask.kind === 'mine') return myListings(ctx);
  return null;
};
