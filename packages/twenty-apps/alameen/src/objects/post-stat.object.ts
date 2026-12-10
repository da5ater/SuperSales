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
    nullable(S.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc'),
    manyToOne(S.post, 'post', 'المنشور', 'IconSpeakerphone', { object: POST.object, field: POST.field.stats }, OnDeleteAction.CASCADE),
    {
      universalIdentifier: S.capturedAt,
      name: 'capturedAt',
      type: FieldType.DATE_TIME,
      label: 'اتاخدت يوم',
      icon: 'IconCalendarEvent',
      isNullable: false,
      defaultValue: 'now',
    },
    {
      universalIdentifier: S.source,
      name: 'source',
      type: FieldType.SELECT,
      label: 'المصدر',
      icon: 'IconSourceCode',
      isNullable: false,
      defaultValue: "'MANUAL'",
      options: options(S.source, [
        ['PAGE_API', 'من الصفحة', 'blue'],
        ['MANUAL', 'بالإيد', 'gray'],
      ]),
    },
    integer(S.reach, 'reach', 'وصل لـ', 'IconUsers'),
    integer(S.plays, 'plays', 'مشاهدات', 'IconPlayerPlay'),
    integer(S.watchTimeSeconds, 'watchTimeSeconds', 'وقت المشاهدة بالثواني', 'IconClock'),
    integer(S.comments, 'comments', 'تعليقات', 'IconMessage'),
    integer(S.shares, 'shares', 'مشاركات', 'IconShare'),
    integer(S.dms, 'dms', 'رسايل', 'IconMessageCircle'),
    ...arabicDefaultFields(S),
  ],
});
