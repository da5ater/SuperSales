import { defineObject, FieldType, NumberDataType } from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable, options } from 'src/fields';
import { LISTING, MARKETING_CAMPAIGN } from 'src/ids';
import { STAGE_LABEL, STAGES } from 'src/marketing/contract';

const F = MARKETING_CAMPAIGN.field;
const colors = { PLAN: 'blue', EDIT: 'purple', REVIEW: 'orange', SCHEDULED: 'turquoise', FOLLOW_UP: 'green' } as const;

export default defineObject({
  universalIdentifier: MARKETING_CAMPAIGN.object,
  nameSingular: 'marketingCampaign',
  namePlural: 'marketingCampaigns',
  labelSingular: 'حملة تسويق',
  labelPlural: 'حملات التسويق',
  description: 'خطة تصوير عرض ومتابعته من غير نشر',
  icon: 'IconMovie',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'الحملة', 'IconAbc', 'اسم العرض وقت بداية الحملة. مثال: بيع شقة وسط البلد'),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', 'العرض اللي هنصوّره. مثال: بيع شقة وسط البلد', { object: LISTING.object, field: LISTING.field.marketingCampaigns }),
    {
      universalIdentifier: F.assigneeId,
      name: 'assigneeId',
      type: FieldType.UUID,
      label: 'رقم المسؤول',
      description: 'رقم عضو الفريق المسؤول عن الخطوة الجاية. مثال: 5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a',
      icon: 'IconUser',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.dueDate,
      name: 'dueDate',
      type: FieldType.DATE,
      label: 'المعاد',
      description: 'يوم تسليم الخطوة الجاية بتوقيت القاهرة. مثال: ١٥ ديسمبر',
      icon: 'IconCalendarDue',
      isNullable: true,
      defaultValue: null,
    },
    nullable(F.blocker, 'blocker', FieldType.TEXT, 'إيه اللي معطّلنا', 'IconAlertCircle', 'السبب اللي مأخّر الخطوة الجاية. مثال: مستنيين المفتاح'),
    {
      universalIdentifier: F.stage,
      name: 'stage',
      type: FieldType.SELECT,
      label: 'المرحلة',
      description: 'الحملة وصلت لفين. تغيير المرحلة مش بينشر حاجة. مثال: مونتاج',
      icon: 'IconProgress',
      isNullable: false,
      defaultValue: "'PLAN'",
      options: options(F.stage, STAGES.map((stage) => [stage, STAGE_LABEL[stage], colors[stage]] as const)),
    },
    {
      universalIdentifier: F.revision,
      name: 'revision',
      type: FieldType.NUMBER,
      label: 'رقم النسخة',
      icon: 'IconVersions',
      description: 'رقم بيزيد مع كل تعديل عشان نحافظ على آخر تغيير. مثال: ٢',
      isNullable: false,
      defaultValue: 1,
      universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
    },
    {
      universalIdentifier: F.mediaHistory,
      name: 'mediaHistory',
      type: FieldType.RAW_JSON,
      label: 'نسخ المونتاج',
      icon: 'IconMovie',
      description: 'سجل التعديلات، بيتكتب من كارت الحملة. مثال: الترجمة والغلاف لكل نسخة',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.mediaRevision,
      name: 'mediaRevision',
      type: FieldType.NUMBER,
      label: 'رقم تعديل المونتاج',
      icon: 'IconVersions',
      description: 'رقم بيزيد مع كل حفظ أو اعتماد للمونتاج. مثال: ٣',
      isNullable: false,
      defaultValue: 1,
      universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
    },
    ...arabicDefaultFields(F),
  ],
});
