import { defineView, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { DEAL_PAYMENT, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = DEAL_PAYMENT.field;
export const PAYMENTS_OF_DEAL_VIEW = uid('view.deal.payments');

// The payments of the Deal being shown, newest first, for the الدفعات tab (as سجل الأسعار on the Property).
export default defineView({
  universalIdentifier: PAYMENTS_OF_DEAL_VIEW,
  name: 'دفعات الصفقة',
  objectUniversalIdentifier: DEAL_PAYMENT.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconCash',
  fields: columns(PAYMENTS_OF_DEAL_VIEW, [F.name, F.purpose, F.amount, F.paidAt, F.method]),
  filters: [
    {
      universalIdentifier: uid(`${PAYMENTS_OF_DEAL_VIEW}.filter.deal`),
      fieldMetadataUniversalIdentifier: F.deal,
      operand: ViewFilterOperand.IS,
      value: JSON.stringify({ selectedRecordIds: [], isCurrentRecordSelected: true }),
    },
  ],
  sorts: [{ universalIdentifier: uid(`${PAYMENTS_OF_DEAL_VIEW}.sort.paidAt`), fieldMetadataUniversalIdentifier: F.paidAt, direction: ViewSortDirection.DESC }],
});
