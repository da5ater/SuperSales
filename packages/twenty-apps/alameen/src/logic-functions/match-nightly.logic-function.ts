import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { BUDGET_SHARE, NIGHTLY_LIMIT, runMatch } from 'src/jobs/match-run';
import { type Run, tracked } from 'src/running/track';

const TIMEOUT_SECONDS = 300;
const MAX_HOLD_SECONDS = 60;

// Nightly: every live offer against every active wish. It backfills after an install and drains what the
// five-minute job left over. `payload.now` (an ISO time) stands in for the clock, for the verify steps.
// `payload.holdSeconds` (at most 60) keeps the run waiting first, one stop check a second, so verify can watch and
// stop a live run on شغال دلوقتي; the cron never passes it.
const handler = async (payload: { now?: string; holdSeconds?: number } | undefined, run: Run) => {
  const hold = Math.min(MAX_HOLD_SECONDS, Math.max(0, Math.floor(payload?.holdSeconds ?? 0)));
  for (let second = 1; second <= hold; second++) {
    run.throwIfStopped();
    run.step(`مستني ${second} من ${hold} ثانية (تجربة)`, (second / hold) * 100);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const now = payload?.now ? new Date(payload.now) : new Date();
  const summary = await runMatch(createApi(), { now, since: null, budgetMs: TIMEOUT_SECONDS * 1000 * BUDGET_SHARE, limit: NIGHTLY_LIMIT }, run);
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.matchNightly,
  name: 'match-nightly',
  description: 'Nightly: match every live offer against every active wish',
  timeoutSeconds: TIMEOUT_SECONDS,
  handler: tracked(crm, 'matchNightly', handler),
  // 03:47 worker local time, after the area roll-up. Off the five-minute job's ticks, so the two seldom
  // start together; when they overlap anyway, a create that meets the other's ids counts them as done.
  cronTriggerSettings: { pattern: '47 3 * * *' },
});
