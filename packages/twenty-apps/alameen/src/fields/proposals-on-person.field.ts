import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { PERSON_B65, PROPOSAL } from 'src/ids';

export default defineField({
  ...oneToMany(PERSON_B65.proposals, 'proposals', 'اترشح له', 'IconShare', 'العروض اللي اترشحت للمشتري. مثال: ترشيح عرض شقة شارع الجيش ١٢٠ م', { object: PROPOSAL.object, field: PROPOSAL.field.buyer }),
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
});
