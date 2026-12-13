import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { posts } from 'src/command-center/modules/posts.module';
import { LOGIC_FUNCTION_B99 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { handleUpload } from 'src/posts/upload-run';
import { type Run, tracked } from 'src/running/track';

// On every change to a listing's ارفع ملفات البوست field: each file becomes a Media checked against
// Facebook's specs, and the new ones are gathered into draft posts on اليوم (src/posts/upload-run.ts).
const handler = async (payload: Partial<DatabaseEventPayload>, run: Run) => {
  if (!payload.recordId) return { skipped: 'no record' };
  return handleUpload(createApi(), payload.recordId, run);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B99.postUpload,
  name: 'post-upload',
  description: 'Turn files dropped on a listing into checked media and draft posts',
  // Two passes over each file (check, then store), up to 20 files, videos of a few hundred MB.
  timeoutSeconds: 900,
  handler: tracked(posts, 'postUpload', handler, { scope: (payload) => payload.recordId }),
  databaseEventTriggerSettings: reactionSettings(posts.reactions.postUpload),
});
