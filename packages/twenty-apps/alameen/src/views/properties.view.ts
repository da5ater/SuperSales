import { defineView, ViewKey, ViewType } from 'twenty-sdk/define';

import { PROPERTY, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = PROPERTY.field;

export default defineView({
  universalIdentifier: uid('view.properties'),
  name: 'كل العقارات',
  objectUniversalIdentifier: PROPERTY.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconBuildingCommunity',
  position: 0,
  fields: columns('view.properties', [
    F.name,
    F.propertyType,
    F.area,
    F.finishing,
    F.sizeM2,
    F.rooms,
    F.floor,
    F.licenceStatus,
    F.lift,
    F.readyToMoveIn,
    F.createdAt,
  ]),
});
