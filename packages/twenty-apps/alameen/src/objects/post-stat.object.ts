import { defineObject, FieldType, OnDeleteAction } from 'twenty-sdk/define';

import { arabicDefaultFields, integer, manyToOne, nullable, options } from 'src/fields';
import { POST, POST_STAT } from 'src/ids';

const S = POST_STAT.field;

// A snapshot of a post's numbers. Append-only: the nightly pull adds PAGE_API rows (one per post and
// capturedAt, unique index post-stat-snapshot), a person types MANUAL ones for group posts.
export default defineObject({
  universalIdentifier: POST_STAT.object,
  nameSingular: 'postStat',
  namePlural: 'postStats',
  labelSingular: 'إحصائية',
  labelPlural: 'الإحصائيات',
  description: 'أرقام بوست في وقت معين',
  icon: 'IconChartBar',
  labelIdentifierFieldMetadataUniversalIdentifier: S.name,
  fields: [
    nullable(S.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc', 'اسم اللقطة، بيتكتب لوحده. مثال: أرقام ريل شقة الجيش ١٥ ديسمبر'),
    manyToOne(S.post, 'post', 'المنشور', 'IconSpeakerphone', 'البوست اللي الأرقام بتاعته. مثال: ريل عرض شقة شارع الجيش ١٢٠ م', { object: POST.object, field: POST.field.stats }, OnDeleteAction.CASCADE),
    {
      universalIdentifier: S.capturedAt,
      name: 'capturedAt',
      type: FieldType.DATE_TIME,
      label: 'اتاخدت يوم',
      description: 'اليوم اللي الأرقام اتاخدت فيه. مثال: ١٥ ديسمبر',
      icon: 'IconCalendarEvent',
      isNullable: false,
      defaultValue: 'now',
    },
    {
      universalIdentifier: S.source,
      name: 'source',
      type: FieldType.SELECT,
      label: 'المصدر',
      description: 'الأرقام جت منين. مثال: من الصفحة',
      icon: 'IconSourceCode',
      isNullable: false,
      defaultValue: "'MANUAL'",
      options: options(S.source, [
        ['PAGE_API', 'من الصفحة', 'blue'],
        ['MANUAL', 'بالإيد', 'gray'],
      ]),
    },
    integer(S.reach, 'reach', 'وصل لـ', 'IconUsers', 'كام شخص وصله البوست. مثال: ٣٬٥٠٠'),
    integer(S.plays, 'plays', 'مشاهدات', 'IconPlayerPlay', 'عدد مرات تشغيل الفيديو. مثال: ١٬٢٠٠'),
    integer(S.watchTimeSeconds, 'watchTimeSeconds', 'وقت المشاهدة بالثواني', 'IconClock', 'مجموع وقت المشاهدة بالثواني. مثال: ٤٢٠٠'),
    integer(S.comments, 'comments', 'تعليقات', 'IconMessage', 'عدد التعليقات. مثال: ١٢'),
    integer(S.shares, 'shares', 'مشاركات', 'IconShare', 'عدد المشاركات. مثال: ٥'),
    integer(S.dms, 'dms', 'رسايل', 'IconMessageCircle', 'عدد الرسايل اللي جت من البوست. مثال: ٣'),
    ...arabicDefaultFields(S),
  ],
});
