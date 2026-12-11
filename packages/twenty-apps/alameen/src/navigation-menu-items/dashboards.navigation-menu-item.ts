import { defineNavigationMenuItem, NavigationMenuItemType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.dashboards'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.dashboard.universalIdentifier,
  position: -5,
});
