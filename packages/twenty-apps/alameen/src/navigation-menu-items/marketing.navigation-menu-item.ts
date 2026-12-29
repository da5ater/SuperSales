import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.marketing'),
  type: NavigationMenuItemType.PAGE_LAYOUT,
  name: 'التسويق',
  icon: 'IconMovie',
  pageLayoutUniversalIdentifier: uid('pageLayout.marketing'),
  position: -75,
});
