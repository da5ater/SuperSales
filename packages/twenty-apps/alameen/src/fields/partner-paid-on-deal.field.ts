import { defineField } from 'twenty-sdk/define';

import { egp } from 'src/fields';
import { DEAL, DEAL_B73 } from 'src/ids';

// Written by the deal-money job from the deal's دفعنا للشريك payments.
export default defineField({
  ...egp,
  universalIdentifier: DEAL_B73.partnerPaidAmount,
  objectUniversalIdentifier: DEAL.object,
  name: 'partnerPaidAmount',
  label: 'دفعنا للشريك',
  description: 'اللي دفعناه للشريك من دفعات الصفقة. محسوب كل ٥ دقايق من الدفعات، متعدلوش. مثال: ٢٬٠٠٠ جنيه',
  icon: 'IconBuildingStore',
});
