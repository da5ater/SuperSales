import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { DEAL_PAYMENT, uid } from 'src/ids';
import { columns, withSum } from 'src/views/columns';

const F = DEAL_PAYMENT.field;
const KEY = 'view.dealPayments';

export default defineView({
  universalIdentifier: uid(KEY),
  name: 'الدفعات',
  objectUniversalIdentifier: DEAL_PAYMENT.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconCash',
  position: 0,
  fields: withSum(columns(KEY, [F.name, F.deal, F.purpose, F.amount, F.paidAt, F.method]), [F.amount]),
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.paidAt`), fieldMetadataUniversalIdentifier: F.paidAt, direction: ViewSortDirection.DESC }],
});
