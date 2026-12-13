import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { posts } from 'src/command-center/modules/posts.module';
import { LOGIC_FUNCTION_B99 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { handlePublish, isPublishStart, PUBLISH_TIMEOUT_SECONDS } from 'src/posts/publish-run';
import { tracked } from 'src/running/track';

// When a post moves from DRAFT to PUBLISHING (Mohamed's publish on اليوم): send it to the Facebook Page, then
// record its link and flip its files to published (src/posts/publish-run.ts). Only that move starts a run, so
// a replayed write, the run's own writes and a hand edit of a published post never send it again.
const handler = async (payload: Partial<DatabaseEventPayload>) => {
  if (!payload.recordId) return { skipped: 'no record' };
  const { before, after } = (payload.properties ?? {}) as { before?: { status?: string }; after?: { status?: string } };
  if (!isPublishStart(before?.status, after?.status)) return { skipped: 'not a publish' };
  return handlePublish(createApi(), payload.recordId, process.env);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B99.postPublish,
  name: 'post-publish',
  description: 'Publish a draft post to the Facebook Page and record its link',
  timeoutSeconds: PUBLISH_TIMEOUT_SECONDS,
  handler: tracked(posts, 'postPublish', handler, { scope: (payload) => payload.recordId }),
  databaseEventTriggerSettings: reactionSettings(posts.reactions.postPublish),
});
