import { defineObject, FieldType, OnDeleteAction } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable } from 'src/fields';
import { DEAL, DEAL_B12, DEAL_VARIABLE, VARIABLE } from 'src/ids';

const F = DEAL_VARIABLE.field;

// A variable that was live on one deal: the الصفقة page's المتغيرات tab adds these, the variable page counts them.
// Destroying either side destroys the row. Twenty's trash does not cascade, so the variable-rows job keeps `shown`
// false while the الصفقة or the variable is in the trash, and the tabs and counts list shown rows only.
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
    nullable(F.name, 'name', FieldType.TEXT, 'ملاحظة', 'IconAbc', 'ملاحظة عن المتغير في الصفقة دي. مثال: جربنا عرض العمولة المقسطة'),
    manyToOne(F.deal, 'deal', 'الصفقة', 'IconHomeDollar', 'الصفقة اللي المتغير كان شغال فيها. مثال: صفقة شقة شارع الجيش ١٢٠ م', { object: DEAL.object, field: DEAL_B12.variables }, OnDeleteAction.CASCADE),
    manyToOne(F.variable, 'variable', 'المتغير', 'IconFlask', 'المتغير اللي كنا بنجربه. مثال: عرض العمولة المقسطة', { object: VARIABLE.object, field: VARIABLE.field.dealVariables }, OnDeleteAction.CASCADE),
    {
      universalIdentifier: F.shown,
      name: 'shown',
      type: FieldType.BOOLEAN,
      label: 'ظاهر',
      icon: 'IconEye',
      description: 'محسوب: لا لو الصفقة أو المتغير في سلة المحذوفات. مثال: نعم',
      isNullable: false,
      defaultValue: true,
    },
    ...arabicDefaultFields(F),
  ],
});
