import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { AREA, uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.areas'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: AREA.object,
  position: -12,
});
