import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { SELLER_STAGES } from 'src/fields/person-stages';
import { PERSON } from 'src/ids';

export { SELLER_STAGES };

// Where a seller stands. Empty means the person is not a seller.
export default defineField({
  universalIdentifier: PERSON.sellerStage,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'sellerStage',
  label: 'مرحلة البايع',
  description: 'البايع وصل لفين. فاضي يعني مش بايع. مثال: اتكلمنا',
  icon: 'IconUserDollar',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.sellerStage, SELLER_STAGES),
});
