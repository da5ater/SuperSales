import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LISTING, LOGIC_FUNCTION, MEDIA } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type GalleryPhoto, type GalleryRow, galleryPhotos } from 'src/media/gallery';
import { mayRead, readViewerAccess } from 'src/roles/viewer';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /s/listing-gallery with `{ listingId }`: the listing's public photos in shot order, `{ photos }`.
// Only hashed photos (the gate Vivia uses): a duplicate is destroyed right after upload and a sent duplicate keeps no checksum.
// The id goes into a query literal, so anything that is not a UUID is refused before a query is built.
export const readGallery = async (api: ReturnType<typeof createApi>, listingId: unknown): Promise<{ photos: GalleryPhoto[]; error?: string }> => {
  if (typeof listingId !== 'string' || !UUID.test(listingId)) return { photos: [], error: 'listingId' };
  const rows = await api.readAll<GalleryRow>(
    'medias',
    'id name shot sortOrder createdAt file { url label } thumbnail { url } widthPx heightPx',
    `{ listingId: { eq: "${listingId}" }, kind: { eq: PHOTO }, visibility: { eq: PUBLIC }, checksum: { is: NOT_NULL } }`,
  );
  return { photos: galleryPhotos(rows) };
};

// Only for a caller whose role may read listings and their media (#82).
const handler = async (event: RoutePayload<{ listingId?: unknown }>) => {
  const api = createApi();
  if (!mayRead(await readViewerAccess(api), [LISTING.object, MEDIA.object])) return { photos: [], error: 'access' };
  return readGallery(api, event.body?.listingId);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.listingGallery,
  name: 'listing-gallery',
  description: 'The public photos of one listing, in shot order, for the gallery on its فيفيا tab',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/listing-gallery', httpMethod: 'POST', isAuthRequired: true },
});
