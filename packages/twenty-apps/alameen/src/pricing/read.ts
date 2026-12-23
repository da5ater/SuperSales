import { AREA, DEAL, GROUP_POST, LISTING, POST, PROPERTY, SIGHTING } from 'src/ids';
import { type createApi, type Money, isPermissionDenied } from 'src/jobs/api';
import { type DealType, type PriceUnit } from 'src/jobs/market';
import { type ViewerAccess } from 'src/roles/viewer';

type Named = { id: string; name: string | null };
type Link = { primaryLinkUrl: string | null } | null;
type Listing = Named & {
  propertyId: string | null;
  status: string;
  listedAt: string | null;
  lastConfirmedAt: string | null;
  dealType: DealType;
  askingPrice: Money;
};
type Home = Named & { sizeM2: number | null; street: string | null; areaId: string | null };
export type Quote = Named & {
  seenAt: string;
  source: string;
  priceUnit: PriceUnit;
  price: Money;
  postUrl: Link;
};
type Contract = Named & {
  agreedAt: string | null;
  stage: string;
  soldPrice: Money;
  askingPrice: Money;
};
type Original = Named & { sightingId: string; postedAt: string | null; text: string | null };
type Promotion = Named & { postedAt: string | null; url: Link };

type Api = Pick<ReturnType<typeof createApi>, 'readWhereIn'>;
const money = '{ amountMicros currencyCode }';

// null means restricted, [] means no links. A hidden field can deny a read even for a readable object.
const allowed = async <T>(viewer: ViewerAccess, object: string, read: () => Promise<T[]>): Promise<T[] | null> => {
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
  const listing = (await allowed(viewer, LISTING.object, () =>
    api.readWhereIn<Listing>('listings', `id name propertyId status listedAt lastConfirmedAt dealType askingPrice ${money}`, 'id', [id])))?.[0];
  if (!listing) return null;
  const home = listing.propertyId ? (await allowed(viewer, PROPERTY.object, () =>
    api.readWhereIn<Home>('properties', 'id name sizeM2 street areaId', 'id', [listing.propertyId!])))?.[0] : null;
  const kind = `dealType: { eq: ${listing.dealType === 'SALE' ? 'SALE' : 'RENT'} }`;
  const [areas, quotes, deals, promotions] = await Promise.all([
    home?.areaId ? allowed(viewer, AREA.object, () => api.readWhereIn<Named>('areas', 'id name', 'id', [home.areaId!])) : [],
    home ? allowed(viewer, SIGHTING.object, () => api.readWhereIn<Quote>(
      'sightings', `id name seenAt source priceUnit price ${money} postUrl { primaryLinkUrl }`, 'propertyId', [home.id], kind)) : [],
    allowed(viewer, DEAL.object, () => api.readWhereIn<Contract>(
      'deals', `id name agreedAt stage soldPrice ${money} askingPrice ${money}`, 'listingId', [listing.id], kind)),
    allowed(viewer, POST.object, () => api.readWhereIn<Promotion>('posts', 'id name postedAt url { primaryLinkUrl }', 'listingId', [listing.id])),
  ]);
  const originals = quotes?.length ? await allowed(viewer, GROUP_POST.object, () => api.readWhereIn<Original>(
    'groupPosts', 'id name sightingId text postedAt', 'sightingId', quotes.map((quote) => quote.id))) : [];
  return {
    listing, home: home ?? null, area: areas?.[0] ?? null,
    quotes: quotes?.sort((a, b) => b.seenAt.localeCompare(a.seenAt)) ?? null,
    originals, deals, promotions,
  };
};

export type Sources = NonNullable<Awaited<ReturnType<typeof readSources>>>;
