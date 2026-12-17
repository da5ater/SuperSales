import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, options } from 'src/fields';
import { DECISION_MARK } from 'src/ids';

const F = DECISION_MARK.field;

// A person's answer to one decision in the queue (القرارات): skipped until the item changes, or snoozed until a
// time. One row per decision key, by an id from the key, so answering twice keeps one row. Written only by the
// decisions queue (src/decisions); not in the menu.
export default defineObject({
  universalIdentifier: DECISION_MARK.object,
  nameSingular: 'decisionMark',
  namePlural: 'decisionMarks',
  labelSingular: 'قرار مؤجل',
  labelPlural: 'قرارات مؤجلة',
  description: 'قرار في القرارات اتخطى أو اتأجل',
  icon: 'IconClockPause',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      // The decision's key: `module.type.recordId`.
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'القرار',
      description: 'مفتاح القرار (القسم.النوع.رقم السجل)، بيتكتب لوحده. مثال: crm.call.due.5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.action,
      name: 'action',
      type: FieldType.SELECT,
      label: 'اتعمل فيه إيه',
      description: 'اتعمل في القرار إيه. مثال: اتأجل',
      icon: 'IconProgressCheck',
      isNullable: false,
      defaultValue: "'SKIPPED'",
      options: options(F.action, [
        ['SKIPPED', 'اتخطى', 'gray'],
        ['SNOOZED', 'اتأجل', 'blue'],
      ]),
    },
    {
      // A snooze hides the decision until then; empty for a skip.
      universalIdentifier: F.until,
      name: 'until',
      type: FieldType.DATE_TIME,
      label: 'لحد امتى',
      description: 'القرار هيرجع يظهر امتى لو اتأجل. مثال: ٢٠ ديسمبر',
      icon: 'IconClock',
      isNullable: true,
      defaultValue: null,
    },
    {
      // The decision's version when it was answered: a skip holds only while the decision is still that version.
      universalIdentifier: F.version,
      name: 'version',
      type: FieldType.TEXT,
      label: 'النسخة',
      description: 'نسخة القرار اللي اتشافت، بتتسجل لوحدها. مثال: 2026-12-15T09:00:00.000Z',
      icon: 'IconVersions',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
