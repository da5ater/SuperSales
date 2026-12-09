import { defineView, ViewKey, ViewType } from 'twenty-sdk/define';

import { uid, WISH } from 'src/ids';
import { columns } from 'src/views/columns';

const F = WISH.field;

export default defineView({
  universalIdentifier: uid('view.wishes'),
  name: 'كل الطلبات',
  objectUniversalIdentifier: WISH.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconHeartSearch',
  position: 0,
  fields: columns('view.wishes', [
    F.name,
    F.buyer,
    F.status,
    F.dealType,
    F.propertyTypes,
    F.wishAreas,
    F.budgetMin,
    F.budgetMax,
    F.paymentMode,
    F.moveInBy,
  ]),
});
