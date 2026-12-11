import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { CALL, uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.calls'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: CALL.object,
  position: -55,
});
