import { defineLogicFunction } from 'twenty-sdk/define';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { runMatch } from 'src/jobs/match-run';

// Each run looks back three windows, so a run that was late or failed is covered by the next ones.
export const RECENT_MINUTES = 15;

// Every five minutes: offers and wishes changed in the last RECENT_MINUTES get their new Matches, which then
// show on اليوم. A cron job, not a database-event trigger: Twenty runs a node process per event, and a burst
// of 200 new listings measured +718 MB and +744 MB on the worker (B6a unit 1), over the 600 MB budget.
const handler = async () => {
  const now = new Date();
  const summary = await runMatch(createApi(), { now, since: new Date(now.getTime() - RECENT_MINUTES * 60_000) });
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.matchRecent,
  name: 'match-recent',
  description: 'Every 5 minutes: match offers and wishes changed in the last 15 minutes',
  timeoutSeconds: 120,
  handler,
  cronTriggerSettings: { pattern: '*/5 * * * *' },
});
