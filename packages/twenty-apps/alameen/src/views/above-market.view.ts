import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { LISTING, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = LISTING.field;
const KEY = 'view.listings.aboveMarket';

// Sale listings still on the market asking more than 20% over the market estimate (#55). The gap is stored
// to a tenth of a point and Twenty's number filter is "at least", so "over 20" is "at least 20.1". View
// filters without a group are ANDed.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'أعلى من السوق',
  objectUniversalIdentifier: LISTING.object,
  type: ViewType.TABLE,
  icon: 'IconTrendingUp',
  position: 2,
  fields: columns(KEY, [F.name, F.property, F.status, F.askingPrice, F.askingGapPercent, F.lastConfirmedAt, F.owner]),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.${F.askingGapPercent}`),
      fieldMetadataUniversalIdentifier: F.askingGapPercent,
      operand: ViewFilterOperand.GREATER_THAN_OR_EQUAL,
      value: '20.1',
    },
    {
      universalIdentifier: uid(`${KEY}.filter.${F.status}`),
      fieldMetadataUniversalIdentifier: F.status,
      operand: ViewFilterOperand.IS_NOT,
      value: ['SOLD', 'WITHDRAWN'],
    },
  ],
});
