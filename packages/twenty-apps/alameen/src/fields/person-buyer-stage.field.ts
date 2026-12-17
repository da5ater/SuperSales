import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { BUYER_STAGES } from 'src/fields/person-stages';
import { PERSON } from 'src/ids';

export { BUYER_STAGES };

// Where a buyer stands. Empty means the person is not a buyer: being a buyer is having this stage, so there is
// no separate role to keep in step with it. A person who also sells has a sellerStage too and shows on both boards.
export default defineField({
  universalIdentifier: PERSON.buyerStage,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.SELECT,
  name: 'buyerStage',
  label: 'مرحلة المشتري',
  description: 'المشتري وصل لفين. فاضي يعني مش مشتري. مثال: مؤهل',
  icon: 'IconUserSearch',
  isNullable: true,
  defaultValue: null,
  options: options(PERSON.buyerStage, BUYER_STAGES),
});
