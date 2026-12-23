import { defineCommandMenuItem } from 'twenty-sdk/define';

import { CALLER_LOOKUP } from 'src/ids';

export default defineCommandMenuItem({
  universalIdentifier: CALLER_LOOKUP.command,
  label: 'مين بيتصل؟',
  isPinned: true,
  availabilityType: 'GLOBAL',
  frontComponentUniversalIdentifier: CALLER_LOOKUP.component,
});
