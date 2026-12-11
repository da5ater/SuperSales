import { defineView } from 'twenty-sdk/define';

import { PROPERTY, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = PROPERTY.field;
export const PROPERTY_FIELDS_VIEW = uid('view.property.fields');

// The العقار tab on the Property page (B16): what the place is, the first thing asked on a call. Its papers,
// price and the rest each have their own tab (property-papers-fields, property-price-fields,
// property-more-fields), in the order the call goes.
export default defineView(
  fieldsView(PROPERTY_FIELDS_VIEW, 'بيانات العقار', PROPERTY.object, [
    F.propertyType,
    F.street,
    F.sizeM2,
    F.rooms,
    F.receptionLayout,
    F.floor,
    F.isTopFloor,
    F.finishing,
    F.lift,
    F.views,
    F.isCorner,
    F.onMainStreet,
    F.readyToMoveIn,
  ]),
);
