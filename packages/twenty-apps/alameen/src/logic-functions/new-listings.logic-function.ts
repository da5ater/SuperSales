import { defineLogicFunction } from 'twenty-sdk/define';

import { AREA, LISTING, LISTING_SEEN, LOGIC_FUNCTION, MEDIA, PROPERTY } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readNewCards } from 'src/pulse/io';
import { userIdOfToken } from 'src/pulse/new-listings';
import { mayRead, readViewerAccess } from 'src/roles/viewer';
import { STANDARD } from 'src/make-it-ours/state';

// What a card shows (#82): the listing and its asking price, its area, who brought it in and its cover photo.
const CARD_OBJECTS = [LISTING.object, LISTING_SEEN.object, PROPERTY.object, AREA.object, MEDIA.object, STANDARD.person.object];
const CARD_FIELDS = [
  { object: LISTING.object, field: LISTING.field.askingPrice },
  { object: LISTING.object, field: LISTING.field.sourcedBy },
  { object: LISTING.object, field: LISTING.field.createdBy },
  { object: STANDARD.person.object, field: STANDARD.person.fields.name },
];

// POST /s/new-listings: the جديد strip's cards for the signed-in user, `{ cards }`. The user is the one in the
// route's own access token (the server put the caller there), never one the body names, so nobody reads
// another user's strip. Empty for a caller whose role may not read what a card shows.
const handler = async () => {
  const userId = userIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN);
  if (!userId) return { cards: [] };
  const api = createApi();
  if (!mayRead(await readViewerAccess(api), CARD_OBJECTS, CARD_FIELDS)) return { cards: [] };
  return { cards: await readNewCards(api, userId, new Date()) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.newListings,
  name: 'new-listings',
  description: 'The جديد strip: listings made or listed in the last 48 hours that this user has not opened',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/new-listings', httpMethod: 'POST', isAuthRequired: true },
});
