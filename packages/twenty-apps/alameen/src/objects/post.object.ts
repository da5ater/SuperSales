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
    nullable(F.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc', 'اسم البوست عشان نميزه. مثال: ريل عرض شقة شارع الجيش ١٢٠ م'),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', 'العرض اللي البوست عنه. مثال: عرض شقة شارع الجيش ١٢٠ م', { object: LISTING.object, field: LISTING_B9.posts }),
    {
      universalIdentifier: F.channel,
      name: 'channel',
      type: FieldType.SELECT,
      label: 'القناة',
      description: 'البوست اتنزل فين. مثال: صفحة فيسبوك',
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
      description: 'شكل البوست. مثال: ريل',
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
      description: 'رابط البوست بعد ما اتنشر. مثال: facebook.com/alamin.dessouk/posts/123',
      icon: 'IconLink',
      isNullable: true,
    },
    nullable(F.externalPostId, 'externalPostId', FieldType.TEXT, 'رقم البوست على القناة', 'IconHash', 'رقم البوست على القناة، بيتسجل لوحده بعد النشر. مثال: 1234567890'),
    {
      universalIdentifier: F.postedAt,
      name: 'postedAt',
      type: FieldType.DATE_TIME,
      label: 'اتنشر يوم',
      description: 'اليوم اللي البوست اتنشر فيه. مثال: ١٥ ديسمبر',
      icon: 'IconCalendarEvent',
      isNullable: false,
      defaultValue: 'now',
    },
    nullable(F.caption, 'caption', FieldType.TEXT, 'الكلام', 'IconAlignRight', 'الكلام المكتوب مع البوست. مثال: شقة ١٢٠ م شارع الجيش، تشطيب سوبر لوكس'),
    nullable(F.ctaKeyword, 'ctaKeyword', FieldType.TEXT, 'كلمة الرد', 'IconKey', 'الكلمة اللي العميل يبعتها عشان نعرف جه من البوست ده، بتتكتب لوحدها. مثال: عرض 4821'),
    oneToMany(F.stats, 'stats', 'الأرقام', 'IconChartBar', 'أرقام البوست اللي اتسجلت على الوقت. مثال: إحصائية ١٥ ديسمبر', { object: POST_STAT.object, field: POST_STAT.field.post }),
    ...arabicDefaultFields(F),
  ],
});
