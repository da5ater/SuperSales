import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { SIGHTING, SIGHTING_B15, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = SIGHTING.field;

export default defineView({
  universalIdentifier: uid('view.sightings'),
  name: 'كل الظهورات',
  objectUniversalIdentifier: SIGHTING.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconEye',
  position: 0,
  fields: columns('view.sightings', [
    F.name,
    F.property,
    SIGHTING_B15.propertyType,
    SIGHTING_B15.area,
    SIGHTING_B15.sizeM2,
    F.price,
    F.priceUnit,
    F.dealType,
    F.source,
    F.seenAt,
    F.poster,
    F.postUrl,
    SIGHTING_B15.locationPrecision,
  ]),
  sorts: [
    { universalIdentifier: uid('view.sightings.sort.seenAt'), fieldMetadataUniversalIdentifier: F.seenAt, direction: ViewSortDirection.DESC },
  ],
});
