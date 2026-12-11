import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { OPS_EVENT, uid } from 'src/ids';

// Right under اليوم (-100): what happened, next to what to do today.
export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.opsEvents'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: OPS_EVENT.object,
  position: -95,
});
