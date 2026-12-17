import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { MODULES } from 'src/command-center/registry';
import { pauseReplies } from 'src/groups/agent-run';
import { LOGIC_FUNCTION_B15 } from 'src/ids';
import { createApi } from 'src/jobs/api';

// POST /s/group-replies-pause `{ reason }`: the desktop watcher ran into Facebook's checkpoint, login or two-step
// page, so the group replies switch goes off until a person turns it back on. `{ ok: true, alreadyOff: true }` when
// it already was, `{ error }` for a body it refuses.
const handler = async (event: RoutePayload<unknown>) => pauseReplies(createApi(), MODULES, event.body, new Date());

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B15.groupRepliesPause,
  name: 'group-replies-pause',
  description: 'Turns the group replies kill switch off when Facebook asks the watcher to verify',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/group-replies-pause', httpMethod: 'POST', isAuthRequired: true },
});
