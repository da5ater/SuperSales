import { defineObject, FieldType, OnDeleteAction } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable } from 'src/fields';
import { DEAL, DEAL_B12, DEAL_VARIABLE, VARIABLE } from 'src/ids';

const F = DEAL_VARIABLE.field;

// A variable that was live on one deal: the الصفقة page's المتغيرات tab adds these, the variable page counts them.
// Removing either side removes the row.
export default defineObject({
  universalIdentifier: DEAL_VARIABLE.object,
  nameSingular: 'dealVariable',
  namePlural: 'dealVariables',
  labelSingular: 'متغير في صفقة',
  labelPlural: 'متغيرات الصفقات',
  description: 'متغير كان شغال في صفقة',
  icon: 'IconFlask',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'ملاحظة', 'IconAbc'),
    manyToOne(F.deal, 'deal', 'الصفقة', 'IconHomeDollar', { object: DEAL.object, field: DEAL_B12.variables }, OnDeleteAction.CASCADE),
    manyToOne(F.variable, 'variable', 'المتغير', 'IconFlask', { object: VARIABLE.object, field: VARIABLE.field.dealVariables }, OnDeleteAction.CASCADE),
    ...arabicDefaultFields(F),
  ],
});
