import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { uid } from 'src/ids';
import { OFFICES_VIEW } from 'src/views/offices.view';

// A VIEW item, not an OBJECT one: an OBJECT item opens Company's first index view, Twenty's own.
export default defineNavigationMenuItem({
  universalIdentifier: uid('menu.offices'),
  type: NavigationMenuItemType.VIEW,
  viewUniversalIdentifier: OFFICES_VIEW,
  position: -50,
});
