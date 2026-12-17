import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { B8_REVERSE, DEAL } from 'src/ids';

export default defineField({
  universalIdentifier: B8_REVERSE.companyPartnerDeals,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.RELATION,
  name: 'partnerDeals',
  label: 'صفقات شاركنا فيها',
  description: 'الصفقات اللي شاركنا فيها المكتب ده. مثال: صفقة شقة شارع الجيش ١٢٠ م',
  icon: 'IconHomeDollar',
  relationTargetObjectMetadataUniversalIdentifier: DEAL.object,
  relationTargetFieldMetadataUniversalIdentifier: DEAL.field.partnerOffice,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
