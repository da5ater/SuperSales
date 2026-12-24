import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, nullable, options } from 'src/fields';
import { PAGE_COMMENT } from 'src/ids';

const F = PAGE_COMMENT.field;

export default defineObject({
  universalIdentifier: PAGE_COMMENT.object,
  nameSingular: 'pageComment',
  namePlural: 'pageComments',
  labelSingular: 'تعليق الصفحة',
  labelPlural: 'تعليقات الصفحة',
  description: 'آخر حالة لتعليق على منشور صفحة المكتب',
  icon: 'IconMessage',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc', 'اسم بيتكتب لوحده من رقم التعليق. مثال: تعليق 456_789'),
    nullable(F.pageKey, 'pageKey', FieldType.TEXT, 'رقم الصفحة', 'IconHash', 'رقم صفحة المكتب على فيسبوك. مثال: 123'),
    nullable(F.postKey, 'postKey', FieldType.TEXT, 'رقم المنشور', 'IconHash', 'رقم المنشور بالكامل على فيسبوك. مثال: 123_456'),
    nullable(F.commentKey, 'commentKey', FieldType.TEXT, 'رقم التعليق', 'IconHash', 'رقم التعليق بالكامل على فيسبوك. مثال: 456_789'),
    nullable(F.replyState, 'replyState', FieldType.TEXT, 'سجل الرد التجريبي', 'IconHistory', 'آخر محاولة للرد على التعليق في وجهة التجربة فقط. مثال: في انتظار التأكيد'),
    nullable(F.authorName, 'authorName', FieldType.TEXT, 'صاحب التعليق', 'IconUser', 'الاسم الظاهر على فيسبوك لو متاح. مثال: سارة'),
    nullable(F.commentText, 'commentText', FieldType.TEXT, 'نص التعليق', 'IconMessage', 'النص زي ما وصل، بيتمسح عند التعديل أو الحذف. مثال: بكام؟'),
    nullable(F.occurredAt, 'occurredAt', FieldType.DATE_TIME, 'وقت الحدث', 'IconCalendar', 'وقت الإشعار من فيسبوك. مثال: ١٥ ديسمبر ٥:٠٠ م'),
    {
      universalIdentifier: F.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'الحالة',
      description: 'حالة التعليق حسب إشعارات الصفحة. مثال: محتاج مراجعة',
      icon: 'IconTag',
      isNullable: false,
      defaultValue: "'RECHECK'",
      options: options(F.status, [
        ['RECEIVED', 'وصل', 'blue'],
        ['RECHECK', 'محتاج مراجعة', 'orange'],
        ['REMOVED', 'اتحذف', 'gray'],
      ]),
    },
    ...arabicDefaultFields(F),
  ],
});
