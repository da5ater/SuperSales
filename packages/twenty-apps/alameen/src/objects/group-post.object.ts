import { defineObject, FieldType, NumberDataType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable, options } from 'src/fields';
import { GROUP, GROUP_POST, OFFICE_B15, SIGHTING, SIGHTING_B15, WISH, WISH_B15 } from 'src/ids';

const F = GROUP_POST.field;

// One post from a Facebook group (B15, #77), as POST /s/group-posts received it. Its id comes from Facebook's post
// id, so a post sent twice is one row. The only thing kept about the poster is their profile link (#49): no name,
// no phone. group-sort fills label to replyStatus once; replyStatus is then Mohamed's (رديت on اليوم).
export default defineObject({
  universalIdentifier: GROUP_POST.object,
  nameSingular: 'groupPost',
  namePlural: 'groupPosts',
  labelSingular: 'بوست جروب',
  labelPlural: 'بوستات الجروبات',
  description: 'بوست من جروب فيسبوك: طلب أو عرض أو سمسار',
  icon: 'IconMessage',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'البوست', 'IconAbc', 'عنوان البوست من الجروب. مثال: مطلوب شقة ٣ أوض في دسوق'),
    nullable(F.postId, 'postId', FieldType.TEXT, 'رقم البوست على فيسبوك', 'IconHash', 'رقم البوست على فيسبوك. مثال: 1234567890123456'),
    manyToOne(F.group, 'group', 'الجروب', 'IconUsersGroup', 'الجروب اللي البوست جه منه. مثال: عقارات دسوق للبيع والإيجار', { object: GROUP.object, field: GROUP.field.posts }),
    {
      universalIdentifier: F.authorLink,
      name: 'authorLink',
      type: FieldType.LINKS,
      label: 'صفحة اللي نزله',
      description: 'صفحة اللي كتب البوست على فيسبوك. مثال: facebook.com/profile.php?id=100012345',
      icon: 'IconUserCircle',
      isNullable: true,
    },
    nullable(F.text, 'text', FieldType.TEXT, 'الكلام', 'IconAlignRight', 'نص البوست زي ما اتكتب. مثال: مطلوب شقة ٣ أوض في الحي الشرقي ميزانية ٢ مليون'),
    nullable(F.postedAt, 'postedAt', FieldType.DATE_TIME, 'اتنشر يوم', 'IconCalendarEvent', 'اليوم اللي البوست اتنشر فيه. مثال: ١٥ ديسمبر'),
    {
      // Empty until group-sort reads it.
      universalIdentifier: F.label,
      name: 'label',
      type: FieldType.SELECT,
      label: 'نوعه',
      description: 'البوست طلب ولا عرض ولا سمسار. مثال: طلب',
      icon: 'IconTag',
      isNullable: true,
      defaultValue: null,
      options: options(F.label, [
        ['REQUEST', 'طلب', 'green'],
        ['LISTING', 'عرض', 'blue'],
        ['BROKER', 'سمسار', 'orange'],
        ['NOISE', 'كلام تاني', 'gray'],
      ]),
    },
    {
      universalIdentifier: F.extracted,
      name: 'extracted',
      type: FieldType.RAW_JSON,
      label: 'اللي اتفهم منه',
      description: 'اللي اتفهم من البوست (بيتكتب لوحده). مثال: {"type": "شقة", "budget": 2000000}',
      icon: 'IconBraces',
      isNullable: true,
      defaultValue: null,
    },
    nullable(F.sortedBy, 'sortedBy', FieldType.TEXT, 'اتفرز بإيه', 'IconRobot', 'rules: القواعد المحلية، llm: الموديل. مثال: rules'),
    nullable(F.sortedAt, 'sortedAt', FieldType.DATE_TIME, 'اتفرز إمتى', 'IconClock', 'البوست اتفرز إمتى. مثال: ١٥ ديسمبر ٣:٠٠ م'),
    manyToOne(F.wish, 'wish', 'الطلب', 'IconHeartSearch', 'الطلب اللي اتعمل من البوست. مثال: طلب أحمد، شقة ٣ أوض', { object: WISH.object, field: WISH_B15.groupPosts }),
    // A listing post's Sighting; the same text posted in another group links to the same one.
    manyToOne(F.sighting, 'sighting', 'الظهور', 'IconEye', 'الظهور اللي البوست ده نسخة منه. مثال: شقة ١٢٠ متر في التجمع', { object: SIGHTING.object, field: SIGHTING_B15.groupPosts }),
    // The poster's Office, when the poster is one we know (a broker post makes it).
    manyToOne(F.office, 'office', 'المكتب', 'IconBuildingStore', 'المكتب اللي نزل البوست، لو عارفينه. مثال: مكتب البيت السعيد', {
      object: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
      field: OFFICE_B15.groupPosts,
    }),
    {
      universalIdentifier: F.template,
      name: 'template',
      type: FieldType.SELECT,
      label: 'نوع الرد',
      description: 'نوع الرد المناسب للبوست. مثال: عندنا مطابق',
      icon: 'IconTemplate',
      isNullable: true,
      defaultValue: null,
      options: options(F.template, [
        ['MATCH', 'عندنا مطابق', 'green'],
        ['BROKER', 'رقم سمسار', 'orange'],
        ['NO_MATCH', 'مفيش مطابق', 'gray'],
      ]),
    },
    nullable(F.draftReply, 'draftReply', FieldType.TEXT, 'الرد المقترح', 'IconMessageReply', 'الرد المقترح على البوست. مثال: عندنا شقة ١٢٠ م في شارع الجيش بسعر ٢٬٤٠٠٬٠٠٠ جنيه'),
    nullable(F.sourceCode, 'sourceCode', FieldType.TEXT, 'الكود', 'IconKey', 'الكود اللي العميل يبعته على واتساب عشان نعرف جه من البوست ده، بيتكتب لوحده. مثال: G-1A2B3C4D'),
    nullable(F.topMatches, 'topMatches', FieldType.TEXT, 'أقرب العروض', 'IconArrowsJoin', 'أقرب العروض للبوست. مثال: عرض شقة شارع الجيش ١٢٠ م'),
    {
      universalIdentifier: F.replyStatus,
      name: 'replyStatus',
      type: FieldType.SELECT,
      label: 'الرد',
      description: 'اترد على البوست ولا لسه. مثال: مستني رد',
      icon: 'IconMessageCheck',
      isNullable: false,
      defaultValue: "'NONE'",
      options: options(F.replyStatus, [
        ['OPEN', 'مستني رد', 'orange'],
        ['REPLIED', 'اترد', 'green'],
        ['NONE', 'مش محتاج', 'gray'],
      ]),
    },
    {
      // group-sort counts the runs that failed on this post; the third labels it كلام تاني with sortedBy `failed`.
      universalIdentifier: F.sortFailures,
      name: 'sortFailures',
      type: FieldType.NUMBER,
      label: 'مرات الفرز اللي فشلت',
      description: 'كام مرة الفرز فشل. مثال: ٢',
      icon: 'IconAlertTriangle',
      isNullable: false,
      defaultValue: 0,
      universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
    },
    nullable(F.sortError, 'sortError', FieldType.TEXT, 'سبب فشل الفرز', 'IconBug', 'سبب فشل الفرز لو حصل. مثال: الموديل مردش في الوقت'),
    {
      // Written once by group-reply (shadow mode: nothing is sent to Facebook); empty until it decides.
      universalIdentifier: F.agentAction,
      name: 'agentAction',
      type: FieldType.SELECT,
      label: 'قرار الوكيل',
      description: 'الوكيل كان هيعمل إيه في البوست ده (تجربة، مفيش حاجة بتتبعت). مثال: رسالة',
      icon: 'IconRobot',
      isNullable: true,
      defaultValue: null,
      options: options(F.agentAction, [
        ['WOULD_DM', 'رسالة', 'green'],
        ['WOULD_COMMENT', 'تعليق', 'blue'],
        ['SKIPPED', 'متردش', 'gray'],
      ]),
    },
    nullable(F.agentReply, 'agentReply', FieldType.TEXT, 'رد الوكيل', 'IconMessageReply', 'الكلام اللي الوكيل كان هيبعته بالظبط وقت ما قرر. مثال: أهلاً بحضرتك، عندنا عرض مناسب لطلبك'),
    nullable(F.agentAt, 'agentAt', FieldType.DATE_TIME, 'الوكيل قرر إمتى', 'IconClock', 'الوقت اللي الوكيل قرر فيه. مثال: ١٥ ديسمبر ١٠:٣٠ ص'),
    {
      // Mohamed's: the agent never writes it. صح on اليوم, or غلط by editing the post.
      universalIdentifier: F.agentMark,
      name: 'agentMark',
      type: FieldType.SELECT,
      label: 'تقييم الوكيل',
      description: 'قرار الوكيل كان صح ولا غلط، بتقيمه إنت. مثال: صح',
      icon: 'IconChecks',
      isNullable: true,
      defaultValue: null,
      options: options(F.agentMark, [
        ['RIGHT', 'صح', 'green'],
        ['WRONG', 'غلط', 'red'],
      ]),
    },
    ...arabicDefaultFields(F),
  ],
});
