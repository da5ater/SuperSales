import { defineObject, FieldType, OnDeleteAction } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable } from 'src/fields';
import { CALL, CALL_B12, CALL_VARIABLE, VARIABLE } from 'src/ids';

const F = CALL_VARIABLE.field;

// A variable that was live on one call: the المكالمة page's المتغيرات tab adds these, the variable page counts them.
// Destroying either side destroys the row. Twenty's trash does not cascade, so the variable-rows job keeps `shown`
// false while the المكالمة or the variable is in the trash, and the tabs and counts list shown rows only.
export default defineObject({
  universalIdentifier: CALL_VARIABLE.object,
  nameSingular: 'callVariable',
  namePlural: 'callVariables',
  labelSingular: 'متغير في مكالمة',
  labelPlural: 'متغيرات المكالمات',
  description: 'متغير كان شغال في مكالمة',
  icon: 'IconFlask',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'ملاحظة', 'IconAbc', 'ملاحظة عن المتغير في المكالمة دي. مثال: جربنا الجملة الجديدة في الافتتاحية'),
    manyToOne(F.call, 'call', 'المكالمة', 'IconPhoneCall', 'المكالمة اللي المتغير كان شغال فيها. مثال: مكالمة أحمد ١٤ ديسمبر', { object: CALL.object, field: CALL_B12.variables }, OnDeleteAction.CASCADE),
    manyToOne(F.variable, 'variable', 'المتغير', 'IconFlask', 'المتغير اللي كنا بنجربه. مثال: افتتاحية المكالمة الجديدة', { object: VARIABLE.object, field: VARIABLE.field.callVariables }, OnDeleteAction.CASCADE),
    {
      universalIdentifier: F.shown,
      name: 'shown',
      type: FieldType.BOOLEAN,
      label: 'ظاهر',
      icon: 'IconEye',
      description: 'محسوب: لا لو المكالمة أو المتغير في سلة المحذوفات. مثال: نعم',
      isNullable: false,
      defaultValue: true,
    },
    ...arabicDefaultFields(F),
  ],
});
