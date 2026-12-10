import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { REPORTS, uid } from 'src/ids';

export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.funnel'),
  type: NavigationMenuItemType.PAGE_LAYOUT,
  name: 'القمع',
  icon: 'IconFilter',
  pageLayoutUniversalIdentifier: REPORTS.funnel.page,
  position: -7,
});
