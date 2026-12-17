import { defineField, NumberDataType, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON_B60 } from 'src/ids';

// The fewest installment years the buyer can manage (#60). Matching reads it for an installments wish whose
// own أقل سنين تقسيط is empty (src/jobs/match-run.ts).
export default defineField({
  universalIdentifier: PERSON_B60.installmentYearsNeeded,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.NUMBER,
  name: 'installmentYearsNeeded',
  label: 'سنين التقسيط',
  description: 'أقل سنين تقسيط المشتري يقدر عليها. مثال: ٥',
  icon: 'IconCalendarRepeat',
  isNullable: true,
  defaultValue: null,
  universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
});
