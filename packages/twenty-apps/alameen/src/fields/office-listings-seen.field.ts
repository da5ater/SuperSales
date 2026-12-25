import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { OFFICE } from 'src/ids';

export default defineField({
  // Derived: written only by office-nightly (src/jobs/office.ts) from sightings and the office's group posts. Never typed by hand.
  universalIdentifier: OFFICE.listingsSeen,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.NUMBER,
  name: 'listingsSeen',
  label: 'منشورات رصدناها للمكتب',
  description: 'بيتحسب كل ليلة من منشورات المكتب واللي رصدناه لأشخاص مرتبطين بيه في آخر ٣٦٥ يوم. افتح نشاط المكتب عشان تشوف التفاصيل. مثال: ١٨',
  icon: 'IconEye',
  isNullable: true,
  defaultValue: null,
});
