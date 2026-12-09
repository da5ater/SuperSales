import { defineLogicFunction } from 'twenty-sdk/define';

import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { runMatch } from 'src/jobs/match-run';

// Nightly: every live offer against every active wish. It catches what the five-minute job cannot see, such
// as a Property moved to another area, and backfills after an install.
const handler = async () => {
  const summary = await runMatch(createApi(), { now: new Date(), since: null });
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.matchNightly,
  name: 'match-nightly',
  description: 'Nightly: match every live offer against every active wish',
  timeoutSeconds: 300,
  handler,
  // 03:45 worker local time, after the area roll-up.
  cronTriggerSettings: { pattern: '45 3 * * *' },
});
