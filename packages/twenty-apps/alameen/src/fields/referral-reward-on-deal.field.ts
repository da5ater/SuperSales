import { defineField } from 'twenty-sdk/define';

import { egp } from 'src/fields';
import { DEAL, DEAL_B67 } from 'src/ids';

export default defineField({
  ...egp,
  universalIdentifier: DEAL_B67.referralReward,
  objectUniversalIdentifier: DEAL.object,
  name: 'referralReward',
  label: 'مكافأة الترشيح',
  description: 'مكافأة اللي رشّح العميل. مثال: ١٬٠٠٠ جنيه',
  icon: 'IconGift',
});
