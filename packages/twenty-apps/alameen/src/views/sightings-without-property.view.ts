import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { SIGHTING, SIGHTING_B15, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = SIGHTING.field;
const KEY = 'view.sightings.withoutProperty';

// Twenty creates a record before its fields are filled, so property cannot be required; this
// view surfaces the sightings nobody linked to a Property yet. group-sort's sightings have no Property by design
// (#80) and would bury the hand-entered ones, so they are left out: only group-sort sets دقة المكان. A group post
// someone typed in by hand still shows here.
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
    {
      universalIdentifier: uid(`${KEY}.filter.handEntered`),
      fieldMetadataUniversalIdentifier: SIGHTING_B15.locationPrecision,
      operand: ViewFilterOperand.IS_EMPTY,
      value: '',
    },
  ],
});
