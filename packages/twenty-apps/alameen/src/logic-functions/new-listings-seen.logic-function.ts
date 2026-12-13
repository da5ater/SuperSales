import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { LISTING, LISTING_SEEN, LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { markSeen, readSeenBy, type Viewer } from 'src/pulse/io';
import { userIdOfToken } from 'src/pulse/new-listings';
import { mayRead, readViewerAccess } from 'src/roles/viewer';

// POST /s/new-listings/seen `{ listingId }`: the signed-in user opened the listing. Answers `{ ok, seenBy }`, who
// has opened it, this user included. Used by a card on جديد and by شافه on the listing's own page.
const handler = async (event: RoutePayload<{ listingId?: unknown }>): Promise<{ ok: boolean; reason?: string; seenBy: Viewer[] }> => {
  const listingId = event.body?.listingId;
  const userId = userIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN);
  if (typeof listingId !== 'string' || !userId) return { ok: false, reason: 'الطلب مش مظبوط', seenBy: [] };
  const api = createApi();
  const viewer = await readViewerAccess(api);
  // #82: only a caller whose role may read the listing and the seen rows, and write their own.
  if (!mayRead(viewer, [LISTING.object, LISTING_SEEN.object]) || !viewer.canUpdate(LISTING_SEEN.object)) {
    return { ok: false, reason: 'مش مسموحلك تشوف ده', seenBy: [] };
  }
  const marked = await markSeen(api, userId, listingId, new Date());
  return { ...marked, seenBy: marked.ok ? await readSeenBy(api, listingId) : [] };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.newListingsSeen,
  name: 'new-listings-seen',
  description: 'Marks a listing as opened by the signed-in user and lists who has opened it',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/new-listings/seen', httpMethod: 'POST', isAuthRequired: true },
});
