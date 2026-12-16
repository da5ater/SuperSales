import { defineCommandMenuItem } from 'twenty-sdk/define';

import { OWNER_CALLED_COMMAND_MENU_ITEM, OWNER_CALLED_FRONT_COMPONENT } from 'src/ids';

// Ctrl K: مالك كلمنا opens the quick-add form in the side panel.
export default defineCommandMenuItem({
  universalIdentifier: OWNER_CALLED_COMMAND_MENU_ITEM,
  label: 'مالك كلمنا',
  isPinned: true,
  availabilityType: 'GLOBAL',
  frontComponentUniversalIdentifier: OWNER_CALLED_FRONT_COMPONENT,
});
