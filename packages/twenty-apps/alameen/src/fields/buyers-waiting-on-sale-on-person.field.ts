import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B60 } from 'src/ids';

const PERSON_OBJECT = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;

// On a seller lead: the buyers who can only pay once this seller's sale closes.
export default defineField({
  universalIdentifier: PERSON_B60.buyersWaitingOnSale,
  objectUniversalIdentifier: PERSON_OBJECT,
  type: FieldType.RELATION,
  name: 'buyersWaitingOnSale',
  label: 'مشترين مستنيين بيعته',
  description: 'المشترين اللي مش هيقدروا يدفعوا إلا لما البايع ده يبيع. مثال: أحمد (مستني بيعة أم محمد)',
  icon: 'IconUsers',
  relationTargetObjectMetadataUniversalIdentifier: PERSON_OBJECT,
  relationTargetFieldMetadataUniversalIdentifier: PERSON_B60.sellFirstLead,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
