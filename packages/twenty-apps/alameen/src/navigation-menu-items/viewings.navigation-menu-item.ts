import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { uid, VIEWING } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.viewings'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: VIEWING.object,
  position: -40,
});
