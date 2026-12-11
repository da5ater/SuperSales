import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { PROPERTY, uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.properties'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: PROPERTY.object,
  position: -90,
});
