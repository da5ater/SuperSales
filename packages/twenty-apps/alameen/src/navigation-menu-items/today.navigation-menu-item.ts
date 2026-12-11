import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { TODAY, uid } from 'src/ids';

// The menu, top to bottom (Mohamed, 2026-12-08): اليوم -100, الأحداث -95 (B17), العقارات -90, العروض -80, الطلبات -70 (B6),
// الناس -60, المكالمات -55 (B6b), المكاتب -50, المعاينات -40 and الصفقات -30 (B6/B8), المهام -20, المناطق -12, الظهورات -11, السوق -10 (B16),
// Dashboards -5. Twenty's own items for these objects (and Opportunities, Notes, the Workflows folder) are
// removed by make-it-ours, so every entry above is the app's.
export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.today'),
  type: NavigationMenuItemType.PAGE_LAYOUT,
  name: 'اليوم',
  icon: 'IconSun',
  pageLayoutUniversalIdentifier: TODAY.page,
  position: -100,
});
