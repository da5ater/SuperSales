import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { MODULES } from 'src/command-center/registry';
import { monthlyDraft, monthlyRows } from 'src/decisions/nurture';
import { readQueue } from 'src/decisions/io';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readViewerAccess } from 'src/roles/viewer';

// POST /s/decisions: the ranked القرارات queue, `{ items, total }`. Read on every load, so it is never stale.
// The body may carry `limit`, a positive whole number of items to return in place of the top 50 (verify asks
// for all of them to prove an item is absent, not merely below the cut). Only what the caller's role may see (#82).
const handler = async (event: RoutePayload<{ limit?: unknown; monthly?: unknown; personId?: unknown; version?: unknown }>) => {
  const limit = event.body?.limit;
  const api = createApi();
  const viewer = await readViewerAccess(api);
  if (event.body?.monthly === 'list') return monthlyRows(api, viewer, new Date(), event.body.personId);
  if (event.body?.monthly === 'draft') return monthlyDraft(api, viewer, new Date(), event.body.personId, event.body.version);
  return readQueue(api, MODULES, viewer, new Date(), typeof limit === 'number' && Number.isInteger(limit) && limit > 0 ? limit : undefined);
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.decisions,
  name: 'decisions',
  description: 'The القرارات queue: every module\'s open decisions, ranked by money and urgency',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/decisions', httpMethod: 'POST', isAuthRequired: true },
});
