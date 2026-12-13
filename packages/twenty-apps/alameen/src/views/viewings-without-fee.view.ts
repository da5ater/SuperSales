import { defineView, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { uid, VIEWING } from 'src/ids';
import { columns } from 'src/views/columns';

const F = VIEWING.field;
const KEY = 'view.viewings.withoutFee';

// Booked viewings with no fee agreed yet (#69, Funnel v2 step 6): the fee is agreed on a call before anyone is
// shown a property. Saving is never blocked; this list and the decision on اليوم are the flag.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'معاينات من غير عمولة',
  objectUniversalIdentifier: VIEWING.object,
  type: ViewType.TABLE,
  icon: 'IconAlertTriangle',
  position: 2,
  fields: columns(KEY, [F.name, F.startsAt, F.status, F.buyer, F.realtor, F.feePercent, F.feeAgreedAt, F.feeCall]),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.status`),
      fieldMetadataUniversalIdentifier: F.status,
      operand: ViewFilterOperand.IS,
      value: ['BOOKED', 'CONFIRMED'],
    },
    {
      universalIdentifier: uid(`${KEY}.filter.feePercent`),
      fieldMetadataUniversalIdentifier: F.feePercent,
      operand: ViewFilterOperand.IS_EMPTY,
      value: '',
    },
  ],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.startsAt`), fieldMetadataUniversalIdentifier: F.startsAt, direction: ViewSortDirection.ASC }],
});
