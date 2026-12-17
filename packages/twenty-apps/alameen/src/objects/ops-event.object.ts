import { defineObject, FieldType, OnDeleteAction, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { arabicDefaultFields } from 'src/fields';
import { LISTING, OPS_EVENT, PERSON, PROPERTY } from 'src/ids';

const F = OPS_EVENT.field;

// One thing that happened in a module (#85): a stage moved, a listing came in, a match was made. Written only by
// the command center's emit() (src/command-center), by an id from the event's type, subject and dedupe key, so
// a replay or a rerun leaves one row. Never updated or deleted. No workspace column: the object lives in the
// workspace's own schema and a function's token cannot leave it.
const reference = (
  universalIdentifier: string,
  name: string,
  label: string,
  icon: string,
  description: string,
  target: string,
  targetField: string,
) => ({
  universalIdentifier,
  name,
  type: FieldType.RELATION as const,
  label,
  icon,
  description,
  relationTargetObjectMetadataUniversalIdentifier: target,
  relationTargetFieldMetadataUniversalIdentifier: targetField,
  universalSettings: { relationType: RelationType.MANY_TO_ONE as const, onDelete: OnDeleteAction.SET_NULL as const, joinColumnName: `${name}Id` },
});

export default defineObject({
  universalIdentifier: OPS_EVENT.object,
  nameSingular: 'opsEvent',
  namePlural: 'opsEvents',
  labelSingular: 'حدث',
  labelPlural: 'الأحداث',
  description: 'اللي حصل في الشغل: عميل اتنقل، عرض جديد، مطابقة',
  icon: 'IconBolt',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      // The Arabic line, from the event's line() in its module.
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'الحدث',
      description: 'اسم الحدث بيتكتب لوحده. مثال: عميل اتنقل لمرحلة مؤهل',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      // `module.event`, such as crm.lead.stage_changed ('type' is a name Twenty reserves). Text, not a select: a new event needs no metadata change;
      // the module contract is the list.
      universalIdentifier: F.eventType,
      name: 'eventType',
      type: FieldType.TEXT,
      label: 'النوع',
      description: 'نوع الحدث، بيتكتب لوحده. مثال: crm.lead.stage_changed',
      icon: 'IconTag',
      isNullable: true,
      defaultValue: null,
    },
    { universalIdentifier: F.module, name: 'module', type: FieldType.TEXT, label: 'القسم', description: 'القسم اللي الحدث جه منه، بيتكتب لوحده. مثال: crm', icon: 'IconApps', isNullable: true, defaultValue: null },
    {
      universalIdentifier: F.version,
      name: 'version',
      type: FieldType.NUMBER,
      label: 'نسخة البيانات',
      description: 'نسخة شكل البيانات في الحدث. مثال: ١',
      icon: 'IconVersions',
      isNullable: true,
      defaultValue: null,
    },
    {
      // When it happened. createdAt is when it was written.
      universalIdentifier: F.occurredAt,
      name: 'occurredAt',
      type: FieldType.DATE_TIME,
      label: 'حصل امتى',
      description: 'الحدث حصل امتى. مثال: ١٥ ديسمبر ٣:٣٠ م',
      icon: 'IconClock',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.subjectObject,
      name: 'subjectObject',
      type: FieldType.TEXT,
      label: 'عن إيه',
      description: 'الحدث عن أنهي نوع سجل. مثال: person',
      icon: 'IconCategory',
      isNullable: true,
      defaultValue: null,
    },
    { universalIdentifier: F.subjectId, name: 'subjectId', type: FieldType.UUID, label: 'رقم السجل', description: 'رقم السجل اللي الحدث عنه. مثال: 5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a', icon: 'IconId', isNullable: true, defaultValue: null },
    reference(F.person, 'person', 'الشخص', 'IconUser', 'الشخص اللي الحدث عنه. مثال: أحمد', STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier, PERSON.opsEvents),
    reference(F.property, 'property', 'العقار', 'IconBuildingSkyscraper', 'العقار اللي الحدث عنه. مثال: شقة شارع الجيش ١٢٠ م', PROPERTY.object, PROPERTY.field.opsEvents),
    reference(F.listing, 'listing', 'العرض', 'IconTag', 'العرض اللي الحدث عنه. مثال: عرض شقة شارع الجيش ١٢٠ م', LISTING.object, LISTING.field.opsEvents),
    {
      // The workspace member who made the change; empty for a job.
      universalIdentifier: F.actorId,
      name: 'actorId',
      type: FieldType.UUID,
      label: 'مين عمله',
      description: 'رقم اللي عمل الحدث. مثال: 2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d',
      icon: 'IconUserCircle',
      isNullable: true,
      defaultValue: null,
    },
    {
      // The event's own data, the shape its module declares for `version`.
      universalIdentifier: F.payload,
      name: 'payload',
      type: FieldType.RAW_JSON,
      label: 'التفاصيل',
      description: 'تفاصيل الحدث (بتتسجل لوحدها). مثال: {"v": 1, "name": "أحمد", "side": "buyer", "from": "STARTED", "to": "QUALIFIED"}',
      icon: 'IconBraces',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
