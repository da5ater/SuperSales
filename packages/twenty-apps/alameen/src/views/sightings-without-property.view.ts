import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { SIGHTING, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = SIGHTING.field;
const KEY = 'view.sightings.withoutProperty';

// Twenty creates a record before its fields are filled, so property cannot be required; this
// view surfaces the sightings nobody linked to a Property yet.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'ظهورات من غير عقار',
  objectUniversalIdentifier: SIGHTING.object,
  type: ViewType.TABLE,
  icon: 'IconUnlink',
  position: 1,
  fields: columns(KEY, [F.name, F.price, F.source, F.seenAt, F.poster, F.postUrl]),
  filters: [
    {
      universalIdentifier: uid(`${KEY}.filter.property`),
      fieldMetadataUniversalIdentifier: F.property,
      operand: ViewFilterOperand.IS_EMPTY,
      value: '',
    },
  ],
});
