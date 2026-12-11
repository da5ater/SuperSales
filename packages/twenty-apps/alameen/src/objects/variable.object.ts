import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, nullable, oneToMany, options } from 'src/fields';
import { CALL_VARIABLE, DEAL_VARIABLE, VARIABLE } from 'src/ids';

const F = VARIABLE.field;

// One thing we change in the offer or the talk to see if it sells better (the vault's 04 Variables notes): a fee,
// a script line, a free viewing. It is written down with the rule that keeps it and the rule that drops it before
// the test starts, and Deals and Calls record which variables were live on them (DealVariable, CallVariable), so
// the decision at check-after is made from the numbers. Only a person moves its status; no job writes it.
export default defineObject({
  universalIdentifier: VARIABLE.object,
  nameSingular: 'variable',
  namePlural: 'variables',
  labelSingular: 'متغير',
  labelPlural: 'المتغيرات',
  description: 'حاجة بنجربها في العرض أو الكلام، وإمتى نثبتها أو نلغيها',
  icon: 'IconFlask',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'المتغير', 'IconAbc'),
    {
      universalIdentifier: F.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'الحالة',
      icon: 'IconProgressCheck',
      isNullable: false,
      defaultValue: "'IDEA'",
      options: options(F.status, [
        ['IDEA', 'فكرة', 'gray'],
        ['TESTING', 'بنجربه', 'blue'],
        ['KEPT', 'ثبتناه', 'green'],
        ['DROPPED', 'لغيناه', 'red'],
      ]),
    },
    nullable(F.keepRule, 'keepRule', FieldType.TEXT, 'نثبته لو', 'IconCircleCheck'),
    nullable(F.dropRule, 'dropRule', FieldType.TEXT, 'نلغيه لو', 'IconCircleX'),
    {
      universalIdentifier: F.checkAfter,
      name: 'checkAfter',
      type: FieldType.DATE,
      label: 'نراجعه بعد',
      icon: 'IconCalendarEvent',
      isNullable: true,
      defaultValue: null,
    },
    nullable(F.testLog, 'testLog', FieldType.TEXT, 'سجل التجربة', 'IconNotes'),
    oneToMany(F.dealVariables, 'dealVariables', 'الصفقات', 'IconHomeDollar', { object: DEAL_VARIABLE.object, field: DEAL_VARIABLE.field.variable }),
    oneToMany(F.callVariables, 'callVariables', 'المكالمات', 'IconPhoneCall', { object: CALL_VARIABLE.object, field: CALL_VARIABLE.field.variable }),
    ...arabicDefaultFields(F),
  ],
});
