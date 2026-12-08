import { defineView } from 'twenty-sdk/define';

import { PROPERTY, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = PROPERTY.field;
export const PROPERTY_FIELDS_VIEW = uid('view.property.fields');

// The البيانات widget on the Property page: the place, then its papers next to the licence, the building,
// then the market and our estimate.
export default defineView(
  fieldsView(PROPERTY_FIELDS_VIEW, 'بيانات العقار', PROPERTY.object, [
    F.propertyType,
    F.street,
    F.latitude,
    F.longitude,
    F.onMainStreet,
    F.isCorner,
    F.sizeM2,
    F.rooms,
    F.receptionLayout,
    F.floor,
    F.isTopFloor,
    F.landShareM2,
    F.views,
    F.licenceStatus,
    F.papersSeen,
    F.papersCheckedAt,
    F.papersCheckedBy,
    F.titleHolder,
    F.coOwners,
    F.finishing,
    F.isNewTower,
    F.lift,
    F.ownersAssociation,
    F.hasElectricityMeter,
    F.hasWaterMeter,
    F.hasGasMeter,
    F.readyToMoveIn,
    F.furnishing,
    F.marketStatus,
    F.marketEstimate,
    F.ourEstimate,
    F.ourEstimateAt,
    F.monthlyRent,
    F.immediateHandover,
    F.purpose,
    F.notes,
    F.createdAt,
    F.createdBy,
    F.updatedAt,
    F.updatedBy,
  ]),
);
