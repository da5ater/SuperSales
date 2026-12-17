import { defineRole } from 'twenty-sdk/define';

import { ROLE } from 'src/ids';
import { buildRole } from 'src/roles/build-role';

// #82: a hired salesperson's seat (src/roles/access.ts). The brother is inside the team and sees everything
// (#117), so he takes شريك or Admin, not this one.
export default defineRole(
  buildRole('salesperson', {
    universalIdentifier: ROLE.salesperson,
    label: 'مندوب',
    description: 'العروض والمشترين والمعاينات والمكالمات، من غير الصفقات وأقل سعر وفلوس المالك',
    icon: 'IconUserDollar',
  }),
);
