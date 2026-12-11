import { defineLogicFunction, type DatabaseEventPayload } from 'twenty-sdk/define';

import { reactionSettings } from 'src/command-center/contract';
import { vivia } from 'src/command-center/modules/vivia.module';
import { LOGIC_FUNCTION_B9 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { runReadiness } from 'src/jobs/readiness-run';

type Media = { listingId?: string | null };

// Readiness of the listing a media is on, and was on: moving a photo between listings fixes both. Created,
// deleted, restored and destroyed media pass the field filter too. checksum is listened to because a media
// counts only once the media-file function has hashed it.
const handler = async (payload: DatabaseEventPayload) => {
  const started = Date.now();
  const { before, after } = payload.properties as { before?: Media; after?: Media };
  const listingIds = [...new Set([before?.listingId, after?.listingId].filter((id): id is string => Boolean(id)))];
  const api = createApi();
  const result = await runReadiness(api, listingIds, new Date(started));
  const summary = { ...result, apiCalls: api.calls(), ms: Date.now() - started };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B9.mediaReadiness,
  name: 'media-readiness',
  description: 'Recompute the Vivia readiness of the listings a media is on and was on',
  timeoutSeconds: 60,
  handler,
  databaseEventTriggerSettings: reactionSettings(vivia.reactions.mediaReadiness),
});
