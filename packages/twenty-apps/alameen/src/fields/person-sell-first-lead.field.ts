import { defineField, FieldType, OnDeleteAction, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B60 } from 'src/ids';

const PERSON_OBJECT = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;

// The seller lead whose sale frees this buyer's money (#60). Often the buyer themselves, as a seller lead; a
// relative's flat is a different person.
export default defineField({
  universalIdentifier: PERSON_B60.sellFirstLead,
  objectUniversalIdentifier: PERSON_OBJECT,
  type: FieldType.RELATION,
  name: 'sellFirstLead',
  label: 'البيعة اللي مستنيها',
  description: 'البيعة اللي المشتري مستنيها عشان فلوسه. مثال: أم محمد (بيع شقتها)',
  icon: 'IconHomeDollar',
  relationTargetObjectMetadataUniversalIdentifier: PERSON_OBJECT,
  relationTargetFieldMetadataUniversalIdentifier: PERSON_B60.buyersWaitingOnSale,
  universalSettings: { relationType: RelationType.MANY_TO_ONE, onDelete: OnDeleteAction.SET_NULL, joinColumnName: 'sellFirstLeadId' },
});
