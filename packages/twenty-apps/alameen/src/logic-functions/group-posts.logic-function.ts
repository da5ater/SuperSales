import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { runIngest } from 'src/groups/ingest';
import { LOGIC_FUNCTION_B15 } from 'src/ids';
import { createApi } from 'src/jobs/api';

// POST /s/group-posts with `{ group: { link, name? }, posts: [{ postId, text, postedAt?, authorLink? }] }`: makes the
// group once and stores each post once, `{ created, skipped }`, or `{ error }` for a body it refuses. group-sort
// sorts them within five minutes.
const handler = async (event: RoutePayload<unknown>) => runIngest(createApi(), event.body);

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B15.groupPostsIngest,
  name: 'group-posts',
  description: 'Stores the posts of one Facebook group, each once',
  timeoutSeconds: 60,
  handler,
  httpRouteTriggerSettings: { path: '/group-posts', httpMethod: 'POST', isAuthRequired: true },
});
