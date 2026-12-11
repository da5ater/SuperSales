import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { DEAL, uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.deals'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: DEAL.object,
  position: -30,
});
