import {
  defineObject,
  FieldType,
  OnDeleteAction,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { arabicDefaultFields, options } from 'src/fields';
import { CALL, PERSON } from 'src/ids';

const F = CALL.field;

// One call, chat or meeting with a Person (#36): how it went, how they felt, and which script, offer and
// funnel we used, so the versions can be compared later. A person logs a call, by hand or through اتابعت and كلمته
// in القرارات; the lead-lifecycle job reads calls as contact and never writes one. A call moves no stage (the
// stages stay a person's decision on the board).
export default defineObject({
  universalIdentifier: CALL.object,
  nameSingular: 'call',
  namePlural: 'calls',
  labelSingular: 'مكالمة',
  labelPlural: 'المكالمات',
  description: 'مكالمة أو شات أو مقابلة مع عميل',
  icon: 'IconPhoneCall',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'الخلاصة',
      description: 'خلاصة المكالمة في سطر. مثال: أحمد مهتم بشقة في الحي الشرقي',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.person,
      name: 'person',
      type: FieldType.RELATION,
      label: 'العميل',
      description: 'العميل اللي اتكلمنا معاه. مثال: أحمد',
      icon: 'IconUser',
      relationTargetObjectMetadataUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: PERSON.calls,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'personId',
      },
    },
    {
      universalIdentifier: F.calledAt,
      name: 'calledAt',
      type: FieldType.DATE_TIME,
      label: 'وقت المكالمة',
      description: 'وقت المكالمة. مثال: ١٥ ديسمبر ٣:٣٠ م',
      icon: 'IconCalendarTime',
      isNullable: false,
      defaultValue: 'now',
    },
    {
      universalIdentifier: F.channel,
      name: 'channel',
      type: FieldType.SELECT,
      label: 'الوسيلة',
      description: 'الكلام كان على إيه. مثال: واتساب',
      icon: 'IconMessages',
      isNullable: false,
      defaultValue: "'PHONE'",
      options: options(F.channel, [
        ['PHONE', 'تليفون', 'blue'],
        ['WHATSAPP', 'واتساب', 'green'],
        ['MESSENGER', 'ماسنجر', 'sky'],
        ['IN_PERSON', 'مقابلة', 'orange'],
      ]),
    },
    {
      // No default: a default would claim a result nobody recorded.
      universalIdentifier: F.outcome,
      name: 'outcome',
      type: FieldType.SELECT,
      label: 'النتيجة',
      description: 'المكالمة خلصت على إيه. مثال: حجز معاد',
      icon: 'IconFlag',
      isNullable: true,
      defaultValue: null,
      options: options(F.outcome, [
        ['NO_ANSWER', 'مردش', 'gray'],
        ['CALL_BACK', 'نكلمه تاني', 'yellow'],
        ['INTERESTED', 'مهتم', 'green'],
        ['BOOKED', 'حجز معاد', 'purple'],
        ['NOT_INTERESTED', 'مش مهتم', 'red'],
        ['WRONG_NUMBER', 'رقم غلط', 'gray'],
        ['SPOKE', 'اتكلمنا', 'blue'],
      ]),
    },
    {
      universalIdentifier: F.emotion,
      name: 'emotion',
      type: FieldType.SELECT,
      label: 'حالته',
      description: 'العميل كان حاسس بإيه في المكالمة. مثال: متحمس',
      icon: 'IconMoodSmile',
      isNullable: true,
      defaultValue: null,
      options: options(F.emotion, [
        ['EXCITED', 'متحمس', 'green'],
        ['CALM', 'هادي', 'blue'],
        ['HESITANT', 'متردد', 'yellow'],
        ['SUSPICIOUS', 'شاكك', 'orange'],
        ['ANNOYED', 'متضايق', 'red'],
      ]),
    },
    // The versions are free text: a select would need an app release for every new script.
    {
      universalIdentifier: F.scriptVersion,
      name: 'scriptVersion',
      type: FieldType.TEXT,
      label: 'نسخة السكريبت',
      description: 'نسخة السكريبت اللي استخدمناه. مثال: v٣',
      icon: 'IconScript',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.offerVersion,
      name: 'offerVersion',
      type: FieldType.TEXT,
      label: 'نسخة العرض',
      description: 'نسخة العرض اللي قلناه. مثال: عمولة ١٪',
      icon: 'IconGift',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.funnelVersion,
      name: 'funnelVersion',
      type: FieldType.TEXT,
      label: 'نسخة الفانل',
      description: 'نسخة الفانل اللي جابت العميل. مثال: فانل الريل ديسمبر',
      icon: 'IconFilter',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.recording,
      name: 'recording',
      type: FieldType.LINKS,
      label: 'التسجيل',
      description: 'رابط تسجيل المكالمة لو وافق. مثال: drive.google.com/file/call-15-dec',
      icon: 'IconMicrophone',
      isNullable: true,
    },
    ...arabicDefaultFields(F),
  ],
});
