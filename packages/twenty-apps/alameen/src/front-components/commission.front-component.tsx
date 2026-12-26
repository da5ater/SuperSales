import { defineFrontComponent } from 'twenty-sdk/define';

import { Commission } from 'src/front-components/commission-board';
import { COMMISSION_FRONT_COMPONENT } from 'src/ids';

export default defineFrontComponent({
  universalIdentifier: COMMISSION_FRONT_COMPONENT,
  name: 'commission-front-component',
  description: 'تحصيل العمولة',
  component: Commission,
});
