import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON } from 'src/ids';

// Someone who asks about many offers and rarely moves (#36). A person sets it; no job reads it yet.
export default defineField({
  universalIdentifier: PERSON.asksALot,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.BOOLEAN,
  name: 'asksALot',
  label: 'بيسأل كتير',
  description: 'بيسأل عن عروض كتير ونادرًا بيقرر. مثال: متعلّم لعميل بيسأل كل يوم',
  icon: 'IconMessageQuestion',
  isNullable: false,
  defaultValue: false,
});
