import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { REPORTS, uid } from 'src/ids';

// الفلوس and القمع sit right before Dashboards (-5); B16's السوق takes -10.
export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.money'),
  type: NavigationMenuItemType.PAGE_LAYOUT,
  name: 'الفلوس',
  icon: 'IconCash',
  pageLayoutUniversalIdentifier: REPORTS.money.page,
  position: -8,
});
