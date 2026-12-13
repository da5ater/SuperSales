import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { GROUP_POST, uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.groupPosts'),
  type: NavigationMenuItemType.OBJECT,
  targetObjectUniversalIdentifier: GROUP_POST.object,
  position: -13,
});
