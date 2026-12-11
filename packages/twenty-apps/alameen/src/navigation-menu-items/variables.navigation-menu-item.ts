import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { uid, VARIABLE } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.variables'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: VARIABLE.object,
  position: -25,
});
