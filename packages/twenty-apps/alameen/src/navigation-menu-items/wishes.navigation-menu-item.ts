import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { uid, WISH } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.wishes'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: WISH.object,
  position: -70,
});
