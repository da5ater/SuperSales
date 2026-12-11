import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { PROPOSAL, uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.proposals'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: PROPOSAL.object,
  position: -45,
});
