import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { CONNECTIONS, uid } from 'src/ids';

// الاتصالات (#148) is set up once and opened rarely: last, after Dashboards (-5).
export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.connections'),
  type: NavigationMenuItemType.PAGE_LAYOUT,
  name: 'الاتصالات',
  icon: 'IconPlugConnected',
  pageLayoutUniversalIdentifier: CONNECTIONS.page,
  position: -3,
});
