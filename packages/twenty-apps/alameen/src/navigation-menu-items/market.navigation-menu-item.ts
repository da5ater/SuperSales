import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { MARKET, uid } from 'src/ids';

// السوق sits after the places it reads (المناطق -12, الظهورات -11) and before Dashboards -5.
export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.market'),
  type: NavigationMenuItemType.PAGE_LAYOUT,
  name: 'السوق',
  icon: 'IconChartBar',
  pageLayoutUniversalIdentifier: MARKET.page,
  position: -10,
});
