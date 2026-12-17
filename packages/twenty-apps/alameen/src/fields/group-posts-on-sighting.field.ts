import { defineField, FieldType, RelationType } from 'twenty-sdk/define';

import { GROUP_POST, SIGHTING, SIGHTING_B15 } from 'src/ids';

// The group posts a Sighting came from (B15 slice 4): the same text posted in two groups is one Sighting.
export default defineField({
  universalIdentifier: SIGHTING_B15.groupPosts,
  objectUniversalIdentifier: SIGHTING.object,
  type: FieldType.RELATION,
  name: 'groupPosts',
  label: 'بوستات الجروبات',
  description: 'البوستات اللي في جروبات مختلفة وفيها نفس الإعلان. مثال: نفس البوست في جروبين',
  icon: 'IconMessages',
  relationTargetObjectMetadataUniversalIdentifier: GROUP_POST.object,
  relationTargetFieldMetadataUniversalIdentifier: GROUP_POST.field.sighting,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
