import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { posts } from 'src/command-center/modules/posts.module';
import { createApi } from 'src/jobs/api';
import { backToDraft, handlePublish, isPublishStart, PUBLISH_TIMEOUT_SECONDS } from 'src/posts/publish-run';
import { trackedFunction } from 'src/running/track';

// When a post moves from DRAFT to PUBLISHING (Mohamed's publish on اليوم): send it to the Facebook Page, then
// record its link and flip its files to published (src/posts/publish-run.ts). Only that move starts a run, so
// a replayed write, the run's own writes and a hand edit of a published post never send it again.
const publishStart = (payload: Partial<DatabaseEventPayload>) => {
  const { before, after } = (payload.properties ?? {}) as { before?: { status?: string }; after?: { status?: string } };
  return payload.recordId && isPublishStart(before?.status, after?.status) ? payload.recordId : null;
};

const handler = async (payload: Partial<DatabaseEventPayload>) => {
  if (!payload.recordId) return { skipped: 'no record' };
  const postId = publishStart(payload);
  if (!postId) return { skipped: 'not a publish' };
  const { after } = (payload.properties ?? {}) as { after?: { listingId?: string | null; updatedAt?: string } };
  return handlePublish(createApi(), postId, process.env, fetch, { listingId: after?.listingId, updatedAt: after?.updatedAt });
};

// With النشر التلقائي off the click is refused: the post goes back to a draft, to be published once it is on.
const onPaused = async (payload: Partial<DatabaseEventPayload>) => {
  const postId = publishStart(payload);
  if (postId) await backToDraft(createApi(), postId, 'النشر التلقائي موقوف: رجّعه من صحة الأقسام على اليوم وانشر تاني');
};

export default defineLogicFunction({
  ...trackedFunction(posts, 'postPublish', handler, { scope: (payload) => payload.recordId, onPaused }),
  name: 'post-publish',
  description: 'Publish a draft post to the Facebook Page and record its link',
  timeoutSeconds: PUBLISH_TIMEOUT_SECONDS,
  databaseEventTriggerSettings: reactionSettings(posts.reactions.postPublish),
});
