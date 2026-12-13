import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { DEAL, DEAL_B73, uid } from 'src/ids';
import { columns, withSum } from 'src/views/columns';

const F = DEAL.field;
const KEY = 'view.deals.partnerOwed';

// What we still owe partner offices (#73): their share less our دفعنا للشريك payments; the footer sums it.
// Derived money is stored to the pound, so "more than 0" is "at least 1".
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'لسه علينا للشركاء',
  objectUniversalIdentifier: DEAL.object,
  type: ViewType.TABLE,
  icon: 'IconBuildingStore',
  position: 4,
  fields: withSum(
    columns(KEY, [F.name, F.partnerOffice, F.partnerSharePercent, F.partnerShareAmount, DEAL_B73.partnerPaidAmount, DEAL_B73.partnerOwedAmount, F.stage, F.agreedAt]),
    [F.partnerShareAmount, DEAL_B73.partnerPaidAmount, DEAL_B73.partnerOwedAmount],
  ),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.${DEAL_B73.partnerOwedAmount}`),
      fieldMetadataUniversalIdentifier: DEAL_B73.partnerOwedAmount,
      operand: ViewFilterOperand.GREATER_THAN_OR_EQUAL,
      value: '1',
    },
  ],
});
