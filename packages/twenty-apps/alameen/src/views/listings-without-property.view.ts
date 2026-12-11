import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { LISTING, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = LISTING.field;
const KEY = 'view.listings.withoutProperty';

// Twenty creates a record before its fields are filled, so property cannot be required; this view
// surfaces the listings nobody linked to a Property yet.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'عروض من غير عقار',
  objectUniversalIdentifier: LISTING.object,
  type: ViewType.TABLE,
  icon: 'IconUnlink',
  position: 1,
  fields: columns(KEY, [F.name, F.status, F.askingPrice, F.owner, F.listedAt]),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.property`),
      fieldMetadataUniversalIdentifier: F.property,
      operand: ViewFilterOperand.IS_EMPTY,
      value: '',
    },
  ],
});
