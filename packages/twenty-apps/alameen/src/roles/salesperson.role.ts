import { defineRole } from 'twenty-sdk/define';

import { ROLE } from 'src/ids';
import { buildRole } from 'src/roles/build-role';

// #82: the brother's seat (src/roles/access.ts).
export default defineRole(
  buildRole('salesperson', {
    universalIdentifier: ROLE.salesperson,
    label: 'مندوب',
    description: 'العروض والمشترين والمعاينات والمكالمات، من غير الصفقات وأقل سعر وفلوس المالك',
    icon: 'IconUserDollar',
  }),
);
