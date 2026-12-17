import { defineRole } from 'twenty-sdk/define';

import { ROLE } from 'src/ids';
import { buildRole } from 'src/roles/build-role';

// #117: an outside agent or broker Mohamed gives a login (src/roles/access.ts).
export default defineRole(
  buildRole('outsider', {
    universalIdentifier: ROLE.outsider,
    label: 'وسيط من برّه',
    description: 'يشوف العروض والعقارات والمناطق بس، من غير المالك ورقمه وأقل سعر والعمولة والعربون',
    icon: 'IconUserShare',
  }),
);
