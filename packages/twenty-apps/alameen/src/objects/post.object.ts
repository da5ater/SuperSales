import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable, oneToMany, options } from 'src/fields';
import { LISTING, LISTING_B9, POST, POST_STAT } from 'src/ids';

const F = POST.field;

// One post of a listing on one channel. externalPostId is the channel's own id: with channel it is the
// nightly pull's idempotency key (unique index post-external-id); hand-pasted group posts have none.
export default defineObject({
  universalIdentifier: POST.object,
  nameSingular: 'post',
  namePlural: 'posts',
  labelSingular: 'منشور',
  labelPlural: 'المنشورات',
  description: 'بوست لعرض على قناة',
  icon: 'IconSpeakerphone',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc'),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', { object: LISTING.object, field: LISTING_B9.posts }),
    {
      universalIdentifier: F.channel,
      name: 'channel',
      type: FieldType.SELECT,
      label: 'القناة',
      icon: 'IconBroadcast',
      isNullable: false,
      defaultValue: "'FB_PAGE'",
      options: options(F.channel, [
        ['FB_PAGE', 'صفحة فيسبوك', 'blue'],
        ['INSTAGRAM', 'إنستجرام', 'pink'],
        ['TIKTOK', 'تيك توك', 'gray'],
        ['WHATSAPP_STATUS', 'حالة واتساب', 'green'],
        ['FB_GROUP', 'جروب فيسبوك', 'sky'],
      ]),
    },
    {
      universalIdentifier: F.postType,
      name: 'postType',
      type: FieldType.SELECT,
      label: 'شكل البوست',
      icon: 'IconLayoutGrid',
      isNullable: false,
      defaultValue: "'PHOTO'",
      options: options(F.postType, [
        ['REEL', 'ريل', 'purple'],
        ['VIDEO', 'فيديو', 'pink'],
        ['PHOTO', 'صورة', 'blue'],
        ['CAROUSEL', 'كذا صورة', 'turquoise'],
        ['TEXT', 'كلام بس', 'gray'],
        ['GROUP_POST', 'بوست جروب', 'sky'],
      ]),
    },
    {
      universalIdentifier: F.url,
      name: 'url',
      type: FieldType.LINKS,
      label: 'الرابط',
      icon: 'IconLink',
      isNullable: true,
    },
    nullable(F.externalPostId, 'externalPostId', FieldType.TEXT, 'رقم البوست على القناة', 'IconHash'),
    {
      universalIdentifier: F.postedAt,
      name: 'postedAt',
      type: FieldType.DATE_TIME,
      label: 'اتنشر يوم',
      icon: 'IconCalendarEvent',
      isNullable: false,
      defaultValue: 'now',
    },
    nullable(F.caption, 'caption', FieldType.TEXT, 'الكلام', 'IconAlignRight'),
    nullable(F.ctaKeyword, 'ctaKeyword', FieldType.TEXT, 'كلمة الرد', 'IconKey', 'الكلمة اللي الناس تبعتها عشان نعرف جم منين'),
    oneToMany(F.stats, 'stats', 'الأرقام', 'IconChartBar', { object: POST_STAT.object, field: POST_STAT.field.post }),
    ...arabicDefaultFields(F),
  ],
});
