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
    nullable(F.name, 'name', FieldType.TEXT, 'المتغير', 'IconAbc', 'اسم الحاجة اللي بنجربها. مثال: افتتاحية المكالمة الجديدة'),
    {
      universalIdentifier: F.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'الحالة',
      description: 'التجربة وصلت لفين. مثال: بنجربه',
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
    nullable(F.keepRule, 'keepRule', FieldType.TEXT, 'نثبته لو', 'IconCircleCheck', 'نثبته لو حصل إيه. مثال: ٣ من ١٠ مكالمات اتحولت لمعاد'),
    nullable(F.dropRule, 'dropRule', FieldType.TEXT, 'نلغيه لو', 'IconCircleX', 'نلغيه لو حصل إيه. مثال: مفيش ولا مكالمة اتحولت لمعاد بعد ١٠ مكالمات'),
    {
      universalIdentifier: F.checkAfter,
      name: 'checkAfter',
      type: FieldType.DATE,
      label: 'نراجعه بعد',
      description: 'نراجع التجربة امتى. مثال: ٣١ ديسمبر',
      icon: 'IconCalendarEvent',
      isNullable: true,
      defaultValue: null,
    },
    nullable(F.testLog, 'testLog', FieldType.TEXT, 'سجل التجربة', 'IconNotes', 'اللي حصل في التجربة. مثال: ١٥ ديسمبر: جربناه في ٥ مكالمات'),
    nullable(F.scriptDraft, 'scriptDraft', FieldType.TEXT, 'مسودة المكالمة الخاصة', 'IconScript', 'الحقول المختارة والنسخ المعتمدة. مثال: افتتاحية المكالمة الأولى'),
    { universalIdentifier: F.scriptRevision, name: 'scriptRevision', type: FieldType.UUID, label: 'مراجعة المسودة', icon: 'IconId', description: 'رقم بيتغيّر مع كل حفظ عشان ما نكتبش فوق تعديل أحدث. مثال: 5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a', isNullable: true, defaultValue: null },
    oneToMany(F.dealVariables, 'dealVariables', 'الصفقات', 'IconHomeDollar', 'الصفقات اللي المتغير كان شغال فيها. مثال: صفقة شقة شارع الجيش ١٢٠ م', { object: DEAL_VARIABLE.object, field: DEAL_VARIABLE.field.variable }),
    oneToMany(F.callVariables, 'callVariables', 'المكالمات', 'IconPhoneCall', 'المكالمات اللي المتغير كان شغال فيها. مثال: مكالمة أحمد ١٤ ديسمبر', { object: CALL_VARIABLE.object, field: CALL_VARIABLE.field.variable }),
    ...arabicDefaultFields(F),
  ],
});
