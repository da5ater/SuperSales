import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { SIGHTING, uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.sightings'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: SIGHTING.object,
  position: -11,
});
