import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { manyToOne } from 'src/fields';
import { PERSON_B11, POST, POST_B11 } from 'src/ids';

const PERSON = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;

// The post or ad that brought this lead (B11, #111): picked by hand for now; the per-post report on القمع counts
// from it.
export default defineField({
  ...manyToOne(PERSON_B11.sourcePost, 'sourcePost', 'جه من بوست', 'IconSpeakerphone', 'البوست أو الإعلان اللي جاب العميل ده، بيتختار باليد. مثال: إعلان شقق التجمع ديسمبر', { object: POST.object, field: POST_B11.leads }),
  objectUniversalIdentifier: PERSON,
});
