import { defineObject, FieldType, NumberDataType } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable, options } from 'src/fields';
import { GROUP, GROUP_POST, SIGHTING, SIGHTING_B15, WISH, WISH_B15 } from 'src/ids';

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
    nullable(F.name, 'name', FieldType.TEXT, 'البوست', 'IconAbc'),
    nullable(F.postId, 'postId', FieldType.TEXT, 'رقم البوست على فيسبوك', 'IconHash'),
    manyToOne(F.group, 'group', 'الجروب', 'IconUsersGroup', { object: GROUP.object, field: GROUP.field.posts }),
    {
      universalIdentifier: F.authorLink,
      name: 'authorLink',
      type: FieldType.LINKS,
      label: 'صفحة اللي نزله',
      icon: 'IconUserCircle',
      isNullable: true,
    },
    nullable(F.text, 'text', FieldType.TEXT, 'الكلام', 'IconAlignRight'),
    nullable(F.postedAt, 'postedAt', FieldType.DATE_TIME, 'اتنشر يوم', 'IconCalendarEvent'),
    {
      // Empty until group-sort reads it.
      universalIdentifier: F.label,
      name: 'label',
      type: FieldType.SELECT,
      label: 'نوعه',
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
      icon: 'IconBraces',
      isNullable: true,
      defaultValue: null,
    },
    nullable(F.sortedBy, 'sortedBy', FieldType.TEXT, 'اتفرز بإيه', 'IconRobot', 'rules: القواعد المحلية، llm: الموديل'),
    nullable(F.sortedAt, 'sortedAt', FieldType.DATE_TIME, 'اتفرز إمتى', 'IconClock'),
    manyToOne(F.wish, 'wish', 'الطلب', 'IconHeartSearch', { object: WISH.object, field: WISH_B15.groupPosts }),
    // A listing post's Sighting; the same text posted in another group links to the same one.
    manyToOne(F.sighting, 'sighting', 'الظهور', 'IconEye', { object: SIGHTING.object, field: SIGHTING_B15.groupPosts }),
    {
      universalIdentifier: F.template,
      name: 'template',
      type: FieldType.SELECT,
      label: 'نوع الرد',
      icon: 'IconTemplate',
      isNullable: true,
      defaultValue: null,
      options: options(F.template, [
        ['MATCH', 'عندنا مطابق', 'green'],
        ['BROKER', 'رقم سمسار', 'orange'],
        ['NO_MATCH', 'مفيش مطابق', 'gray'],
      ]),
    },
    nullable(F.draftReply, 'draftReply', FieldType.TEXT, 'الرد المقترح', 'IconMessageReply'),
    nullable(F.sourceCode, 'sourceCode', FieldType.TEXT, 'الكود', 'IconKey', 'الكود اللي العميل يبعته على واتساب عشان نعرف جه من البوست ده'),
    nullable(F.topMatches, 'topMatches', FieldType.TEXT, 'أقرب العروض', 'IconArrowsJoin'),
    {
      universalIdentifier: F.replyStatus,
      name: 'replyStatus',
      type: FieldType.SELECT,
      label: 'الرد',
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
      icon: 'IconAlertTriangle',
      isNullable: false,
      defaultValue: 0,
      universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
    },
    nullable(F.sortError, 'sortError', FieldType.TEXT, 'سبب فشل الفرز', 'IconBug'),
    ...arabicDefaultFields(F),
  ],
});
