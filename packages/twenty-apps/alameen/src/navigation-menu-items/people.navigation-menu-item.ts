import { defineNavigationMenuItem, NavigationMenuItemType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.people'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  position: -60,
});
