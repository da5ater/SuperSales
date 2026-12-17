import { defineField } from 'twenty-sdk/define';

import { egp } from 'src/fields';
import { DEAL, DEAL_B73 } from 'src/ids';

// Written by the deal-money job: the partner office's share less what we paid it, never below 0.
export default defineField({
  ...egp,
  universalIdentifier: DEAL_B73.partnerOwedAmount,
  objectUniversalIdentifier: DEAL.object,
  name: 'partnerOwedAmount',
  label: 'باقي للشريك',
  description: 'نصيب الشريك ناقص اللي دفعناله، مش أقل من صفر. محسوب كل ٥ دقايق من الدفعات، متعدلوش. مثال: ٣٬٠٠٠ جنيه',
  icon: 'IconCashOff',
});
