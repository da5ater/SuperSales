import { AREA, DEAL, GROUP_POST, LISTING, POST, PROPERTY, SIGHTING } from 'src/ids';
import { type createApi, type Money, isPermissionDenied } from 'src/jobs/api';
import { type DealType, type PriceUnit } from 'src/jobs/market';
import { STANDARD } from 'src/make-it-ours/state';
import { type ViewerAccess } from 'src/roles/viewer';

type Named = { id: string; name: string | null };
type Link = { primaryLinkUrl: string | null } | null;
export type Contact = { id: string; name: { firstName: string | null; lastName: string | null } | null };
type Recorded = { createdBy?: { name: string | null; source?: string | null } | null };
type Listing = Named & Recorded & {
  downPaymentPercent?: number | null;
  installmentYears?: number | null;
  negotiable?: boolean;
  sourcedBy?: Contact | null;
  owner?: Contact | null;
  propertyId: string | null;
  status: string;
  listedAt: string | null;
  lastConfirmedAt: string | null;
  dealType: DealType;
  askingPrice: Money;
};
export type Home = Named & {
  sizeM2: number | null;
  street: string | null;
  areaId: string | null;
  propertyType: string | null;
  finishing: string | null;
  latitude: number | null;
  longitude: number | null;
};
export type Quote = Named & Recorded & {
  poster?: Contact | null;
  recordedAt?: string | null;
  propertyId: string | null;
  areaId: string | null;
  propertyType: string | null;
  sizeM2: number | null;
  locationPrecision: string | null;
  seenAt: string;
  source: string;
  priceUnit: PriceUnit;
  price: Money;
  postUrl: Link;
};
export type Contract = Named & {
  propertyId: string | null;
  listingId: string | null;
  agreedAt: string | null;
  stage: string;
  soldPrice: Money;
  askingPrice: Money;
};
export type Original = Named & { authorLink?: Link; sightingId: string; postedAt: string | null; text: string | null };
type Promotion = Named & { postedAt: string | null; url: Link };

export type Api = Pick<ReturnType<typeof createApi>, 'readWhereIn'>;
export const homeFields = 'id name sizeM2 street areaId propertyType finishing latitude longitude';
const money = '{ amountMicros currencyCode }';

export const quoteFields = `id name seenAt source priceUnit price ${money} postUrl { primaryLinkUrl } propertyId areaId propertyType sizeM2 locationPrecision`;
export const contractFields = `id name agreedAt stage soldPrice ${money} askingPrice ${money} propertyId listingId`;
export const originalFields = `id name sightingId text postedAt`;
// null means restricted, [] means no links. A hidden field can deny a read even for a readable object.
export const allowed = async <T>(viewer: ViewerAccess, object: string, read: () => Promise<T[]>): Promise<T[] | null> => {
  if (!viewer.canRead(object)) return null;
  try {
    return await read();
  } catch (error) {
    if (!isPermissionDenied(error)) throw error;
    return null;
  }
};

export const readSources = async (api: Api, viewer: ViewerAccess, id: unknown) => {
  if (typeof id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return null;
  const names = viewer.canReadField(STANDARD.person.object, STANDARD.person.fields.name);
  const listingField = (field: string) => viewer.canReadField(LISTING.object, field);
  const sightingField = (field: string) => viewer.canReadField(SIGHTING.object, field);
  const contact = '{ id name { firstName lastName } }';
  const listing = (await allowed(viewer, LISTING.object, () =>
    api.readWhereIn<Listing>('listings', `id name propertyId status listedAt lastConfirmedAt dealType askingPrice ${money}
      ${listingField(LISTING.field.downPaymentPercent) ? 'downPaymentPercent' : ''}
      ${listingField(LISTING.field.installmentYears) ? 'installmentYears' : ''}
      ${listingField(LISTING.field.negotiable) ? 'negotiable' : ''}
      ${names && listingField(LISTING.field.sourcedBy) ? 'sourcedBy ' + contact : ''}
      ${names && listingField(LISTING.field.owner) ? 'owner ' + contact : ''}
      ${listingField(LISTING.field.createdBy) ? 'createdBy { name source }' : ''}`, 'id', [id])))?.[0];
  if (!listing) return null;
  const home = listing.propertyId ? (await allowed(viewer, PROPERTY.object, () =>
    api.readWhereIn<Home>('properties', homeFields, 'id', [listing.propertyId!])))?.[0] : null;
  if (listing.dealType !== 'SALE' && listing.dealType !== 'RENT') return null;
  const kind = `dealType: { eq: ${listing.dealType} }`;
  const [areas, quotes, deals, promotions] = await Promise.all([
    home?.areaId ? allowed(viewer, AREA.object, () => api.readWhereIn<Named>('areas', 'id name', 'id', [home.areaId!])) : [],
    home ? allowed(viewer, SIGHTING.object, () => api.readWhereIn<Quote>(
      'sightings', `${quoteFields}
        ${names && sightingField(SIGHTING.field.poster) ? 'poster ' + contact : ''}
        ${sightingField(SIGHTING.field.recordedAt) ? 'recordedAt' : ''}
        ${sightingField(SIGHTING.field.createdBy) ? 'createdBy { name }' : ''}`, 'propertyId', [home.id], kind)) : [],
    allowed(viewer, DEAL.object, () => api.readWhereIn<Contract>(
      'deals', contractFields, 'listingId', [listing.id], kind)),
    allowed(viewer, POST.object, () => api.readWhereIn<Promotion>('posts', 'id name postedAt url { primaryLinkUrl }', 'listingId', [listing.id])),
  ]);
  const originals = quotes?.length ? await allowed(viewer, GROUP_POST.object, () => api.readWhereIn<Original>(
    'groupPosts', `${originalFields}
      ${viewer.canReadField(GROUP_POST.object, GROUP_POST.field.authorLink) ? 'authorLink { primaryLinkUrl }' : ''}`,
    'sightingId', quotes.map((quote) => quote.id))) : [];
  return {
    listing, home: home ?? null, area: areas?.[0] ?? null,
    quotes: quotes?.sort((a, b) => b.seenAt.localeCompare(a.seenAt)) ?? null,
    originals, deals, promotions,
  };
};

export type Sources = NonNullable<Awaited<ReturnType<typeof readSources>>>;
