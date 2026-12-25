import { defineView } from 'twenty-sdk/define';

import { PROPERTY, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = PROPERTY.field;
export const PROPERTY_MORE_FIELDS_VIEW = uid('view.property.fields.more');

// The كمان tab on the Property page: everything a call rarely needs first, and who changed the record.
export default defineView(
  fieldsView(PROPERTY_MORE_FIELDS_VIEW, 'باقي بيانات العقار', PROPERTY.object, [
    F.landShareM2,
    F.isNewTower,
    F.ownersAssociation,
    F.hasElectricityMeter,
    F.hasWaterMeter,
    F.hasGasMeter,
    F.furnishing,
    F.immediateHandover,
    F.purpose,
    F.frontage,
    F.permittedUse,
    F.irrigation,
    F.roadAccess,
    F.latitude,
    F.longitude,
    F.notes,
    F.createdAt,
    F.createdBy,
    F.updatedAt,
    F.updatedBy,
  ]),
);
