import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { DEAL, uid } from 'src/ids';
import { columns, withSum } from 'src/views/columns';

const F = DEAL.field;
const KEY = 'view.deals.uncollected';

// Commission still owed on deals that did not fall through; the footer's SUM is the number B11 reports.
// Derived money is stored to the pound, so "more than 0" is "at least 1". View filters without a group are ANDed.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'عمولة لسه ما اتحصلتش',
  objectUniversalIdentifier: DEAL.object,
  type: ViewType.TABLE,
  icon: 'IconCashOff',
  position: 2,
  fields: withSum(
    columns(KEY, [F.name, F.stage, F.buyer, F.seller, F.buyerUncollected, F.sellerUncollected, F.commissionUncollected, F.commissionCollection, F.agreedAt, F.collectionDueDate, F.collectionFollowUpDate]),
    [F.buyerUncollected, F.sellerUncollected, F.commissionUncollected],
  ),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.${F.commissionUncollected}`),
      fieldMetadataUniversalIdentifier: F.commissionUncollected,
      operand: ViewFilterOperand.GREATER_THAN_OR_EQUAL,
      value: '1',
    },
    {
      universalIdentifier: uid(`${KEY}.filter.${F.stage}`),
      fieldMetadataUniversalIdentifier: F.stage,
      operand: ViewFilterOperand.IS_NOT,
      value: ['FELL_THROUGH'],
    },
  ],
});
