import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { BUDGET_SHARE, RECENT_LIMIT, runMatch } from 'src/jobs/match-run';
import { type Run, tracked } from 'src/running/track';

// Each run looks back three windows, so a run that was late or failed is covered by the next ones.
export const RECENT_MINUTES = 15;
const TIMEOUT_SECONDS = 120;

// Every five minutes: offers, properties, wishes, wish areas and people changed in the last RECENT_MINUTES
// get their new Matches, which then show on اليوم. A cron job, not a database-event trigger: Twenty runs a
// node process per event, and a burst of 200 new listings measured +718 MB and +744 MB on the worker (B6a
// unit 1), over the 600 MB budget. `payload.now` (an ISO time) stands in for the clock, for the verify steps.
const handler = async (payload: { now?: string } | undefined, run: Run) => {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const summary = await runMatch(createApi(), {
    now,
    since: new Date(now.getTime() - RECENT_MINUTES * 60_000),
    budgetMs: TIMEOUT_SECONDS * 1000 * BUDGET_SHARE,
    limit: RECENT_LIMIT,
  }, run);
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.matchRecent,
  name: 'match-recent',
  description: 'Every 5 minutes: match offers and wishes changed in the last 15 minutes',
  timeoutSeconds: TIMEOUT_SECONDS,
  handler: tracked(crm, 'matchRecent', handler),
  cronTriggerSettings: { pattern: '*/5 * * * *' },
});
