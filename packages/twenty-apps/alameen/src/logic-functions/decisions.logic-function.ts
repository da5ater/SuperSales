import { defineLogicFunction } from 'twenty-sdk/define';

import { MODULES } from 'src/command-center/registry';
import { readQueue } from 'src/decisions/io';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';

// POST /s/decisions: the ranked القرارات queue, `{ items, total }`. Read on every load, so it is never stale.
const handler = async () => readQueue(createApi(), MODULES, new Date());

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.decisions,
  name: 'decisions',
  description: 'The القرارات queue: every module\'s open decisions, ranked by money and urgency',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/decisions', httpMethod: 'POST', isAuthRequired: true },
});
