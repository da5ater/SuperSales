import { defineLogicFunction } from 'twenty-sdk/define';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readNewCards } from 'src/pulse/io';
import { userIdOfToken } from 'src/pulse/new-listings';

// POST /s/new-listings: the جديد strip's cards for the signed-in user, `{ cards }`. The user is the one in the
// route's own access token (the server put the caller there), never one the body names, so nobody reads
// another user's strip.
const handler = async () => {
  const userId = userIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN);
  if (!userId) return { cards: [] };
  return { cards: await readNewCards(createApi(), userId, new Date()) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.newListings,
  name: 'new-listings',
  description: 'The جديد strip: listings made or listed in the last 48 hours that this user has not opened',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/new-listings', httpMethod: 'POST', isAuthRequired: true },
});
