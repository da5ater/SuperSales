import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { MODULES } from 'src/command-center/registry';
import { act, type Answer, type Outcome } from 'src/decisions/io';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { readViewerAccess } from 'src/roles/viewer';

type Body = { key?: unknown; action?: unknown; until?: unknown; version?: unknown };

// The body is the front's, so it is checked here: anything else answers ok:false.
const answerOf = ({ action, until, version }: Body): Answer | null => {
  if (typeof version !== 'string') return null;
  if (action === 'approve' || action === 'skip') return { action, version };
  if (action === 'snooze' && typeof until === 'string') return { action, until, version };
  return null;
};

// POST /s/decisions/act: approve, skip or snooze one item of the queue. Answers `{ ok, reason? }`, never an
// error for an item someone else already settled. Only on what the caller's role may see and change (#82).
const handler = async (event: RoutePayload<Body>): Promise<Outcome> => {
  const key = event.body?.key;
  const answer = event.body ? answerOf(event.body) : null;
  if (typeof key !== 'string' || !answer) return { ok: false, reason: 'الطلب مش مظبوط' };
  const api = createApi();
  const viewer = await readViewerAccess(api);
  return act(api, MODULES, viewer, key, answer, new Date());
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.decisionsAct,
  name: 'decisions-act',
  description: 'Approve, skip or snooze one decision of the القرارات queue',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/decisions/act', httpMethod: 'POST', isAuthRequired: true },
});
