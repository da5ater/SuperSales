import { defineRole } from 'twenty-sdk/define';

import {
  AREA, AREA_B15, DEAL, DEAL_B12, DEAL_B59, DEAL_B67, DEAL_B73, JOB_RUN, LISTING, LISTING_B9, LISTING_B65, LISTING_B73, LISTING_B99,
  PROPERTY, PROPERTY_B9, SIGHTING, SIGHTING_B15, uid,
} from 'src/ids';

const systemFields = new Set(['createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy']);

const restrict = (objectUniversalIdentifier: string, fields: Record<string, string>, inputs: string[], outputs: string[] = []) =>
  Object.entries(fields)
    .filter(([name, id]) => !systemFields.has(name) && !outputs.includes(id))
    .map(([, fieldUniversalIdentifier]) => ({
      objectUniversalIdentifier,
      fieldUniversalIdentifier,
      canUpdateFieldValue: false,
      ...(inputs.includes(fieldUniversalIdentifier) ? {} : { canReadFieldValue: false }),
    }));

export default defineRole({
  universalIdentifier: uid('role.areaPriceCalculator'),
  label: 'حاسبة أسعار المناطق',
  canReadAllObjectRecords: false,
  canUpdateAllObjectRecords: false,
  canSoftDeleteAllObjectRecords: false,
  canDestroyAllObjectRecords: false,
  canUpdateAllSettings: false,
  canAccessAllTools: false,
  canBeAssignedToUsers: false,
  canBeAssignedToAgents: false,
  canBeAssignedToApiKeys: false,
  permissionFlagUniversalIdentifiers: [],
  objectPermissions: [SIGHTING, DEAL, AREA, PROPERTY, LISTING, JOB_RUN].map(({ object }) => ({
    objectUniversalIdentifier: object,
    canReadObjectRecords: true,
    canUpdateObjectRecords: object !== SIGHTING.object && object !== DEAL.object,
    canSoftDeleteObjectRecords: object === JOB_RUN.object,
    canDestroyObjectRecords: false,
  })),
  fieldPermissions: [
    ...restrict(SIGHTING.object, { ...SIGHTING.field, ...SIGHTING_B15 }, [
      SIGHTING.field.seenAt, SIGHTING.field.dealType, SIGHTING.field.source, SIGHTING.field.property, SIGHTING.field.priceUnit, SIGHTING.field.price,
    ]),
    ...restrict(DEAL.object, { ...DEAL.field, ...DEAL_B12, ...DEAL_B59, ...DEAL_B67, ...DEAL_B73 }, [
      DEAL.field.agreedAt, DEAL.field.dealType, DEAL.field.stage, DEAL.field.property, DEAL.field.soldPrice,
    ]),
    ...restrict(AREA.object, { ...AREA.field, ...AREA_B15 }, [], [AREA.field.medianPricePerM2, AREA.field.priceAudit]),
    ...restrict(PROPERTY.object, { ...PROPERTY.field, ...PROPERTY_B9 }, [PROPERTY.field.area, PROPERTY.field.sizeM2], [PROPERTY.field.marketEstimate]),
    ...restrict(LISTING.object, { ...LISTING.field, ...LISTING_B9, ...LISTING_B65, ...LISTING_B73, ...LISTING_B99 }, [
      LISTING.field.dealType, LISTING.field.property, LISTING.field.askingPrice,
    ], [LISTING.field.askingGapPercent]),
  ],
});
