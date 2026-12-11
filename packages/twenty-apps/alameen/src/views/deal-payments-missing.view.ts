import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { DEAL_PAYMENT, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = DEAL_PAYMENT.field;
const KEY = 'view.dealPayments.missing';

// Payments nobody said the purpose of yet: they count on no deal until someone does.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'الدفعات الناقصة',
  objectUniversalIdentifier: DEAL_PAYMENT.object,
  type: ViewType.TABLE,
  icon: 'IconAlertTriangle',
  position: 1,
  fields: columns(KEY, [F.name, F.deal, F.purpose, F.amount, F.paidAt, F.method]),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.${F.purpose}`),
      fieldMetadataUniversalIdentifier: F.purpose,
      operand: ViewFilterOperand.IS_EMPTY,
      value: '',
    },
  ],
});
