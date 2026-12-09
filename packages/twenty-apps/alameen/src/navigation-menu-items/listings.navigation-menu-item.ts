import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { LISTING, uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.listings'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: LISTING.object,
  position: -80,
});
