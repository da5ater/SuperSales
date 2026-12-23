import { defineLogicFunction } from 'twenty-sdk/define';

import { system } from 'src/command-center/modules/system.module';
import { trialHealth } from 'src/connections/trial';
import { trackedFunction } from 'src/running/track';

const handler = async () => {
  const accounts = await trialHealth(process.env);
  return { checked: accounts.length, warnings: accounts.filter((item) => item.warning).length };
};

export default defineLogicFunction({
  ...trackedFunction(system, 'connectionsDaily', handler),
  name: 'connections-daily',
  description: 'Daily checks for the local Page and Vivia trial sessions',
  timeoutSeconds: 60,
  cronTriggerSettings: { pattern: '17 6 * * *' },
});
