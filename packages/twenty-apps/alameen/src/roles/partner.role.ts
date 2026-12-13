import { defineRole } from 'twenty-sdk/define';

import { ROLE } from 'src/ids';
import { buildRole } from 'src/roles/build-role';

// #82: Dad's seat (src/roles/access.ts).
export default defineRole(
  buildRole('partner', {
    universalIdentifier: ROLE.partner,
    label: 'شريك',
    description: 'كل شغل العروض والمشترين، والصفقات ونصيبه منها، من غير الإعدادات',
    icon: 'IconUserStar',
  }),
);
