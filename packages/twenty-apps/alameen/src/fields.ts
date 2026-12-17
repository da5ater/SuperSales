import { FieldType, NumberDataType, OnDeleteAction, RelationType, type defineObject } from 'twenty-sdk/define';
import { v5 } from 'uuid';

export type ObjectField = Parameters<typeof defineObject>[0]['fields'][number];

type DefaultFieldIds = Record<
  'createdAt' | 'updatedAt' | 'deletedAt' | 'createdBy' | 'updatedBy',
  string
>;

// Twenty's default fields with Arabic labels. Type, nullability and default match what the SDK
// would add (twenty-sdk get-default-object-fields), so only the label differs.
export const arabicDefaultFields = (ids: DefaultFieldIds): ObjectField[] => [
  {
    universalIdentifier: ids.createdAt,
    name: 'createdAt',
    type: FieldType.DATE_TIME,
    label: 'تاريخ التسجيل',
    description: 'اليوم والوقت اللي السجل اتعمل فيهم، بيتسجل لوحده. مثال: ١٥ ديسمبر ٢٠٢٦ ١٠:٣٠ ص',
    icon: 'IconCalendar',
    isNullable: false,
    defaultValue: 'now',
  },
  {
    universalIdentifier: ids.updatedAt,
    name: 'updatedAt',
    type: FieldType.DATE_TIME,
    label: 'آخر تعديل',
    description: 'آخر مرة السجل اتعدل فيها، بتتسجل لوحدها. مثال: ١٦ ديسمبر ٢٠٢٦ ٣:٠٠ م',
    icon: 'IconCalendarClock',
    isNullable: false,
    defaultValue: 'now',
  },
  {
    universalIdentifier: ids.deletedAt,
    name: 'deletedAt',
    type: FieldType.DATE_TIME,
    label: 'تاريخ الحذف',
    description: 'اليوم اللي السجل اتحذف فيه (فاضي لو لسه موجود). مثال: ١٧ ديسمبر ٢٠٢٦',
    icon: 'IconCalendarClock',
    isNullable: true,
    defaultValue: null,
  },
  {
    universalIdentifier: ids.createdBy,
    name: 'createdBy',
    type: FieldType.ACTOR,
    label: 'سجّله',
    description: 'مين سجّل السجل، بيتسجل لوحده. مثال: محمد (إدخال يدوي)',
    icon: 'IconCreativeCommonsSa',
    isNullable: false,
    defaultValue: { name: "''", source: "'MANUAL'" },
  },
  {
    universalIdentifier: ids.updatedBy,
    name: 'updatedBy',
    type: FieldType.ACTOR,
    label: 'آخر من عدّل',
    description: 'آخر واحد عدّل السجل، بيتسجل لوحده. مثال: محمود (إدخال يدوي)',
    icon: 'IconUserCircle',
    isNullable: false,
    defaultValue: { name: "''", source: "'MANUAL'" },
  },
];

type Color = 'gray' | 'blue' | 'green' | 'orange' | 'red' | 'purple' | 'turquoise' | 'sky' | 'yellow' | 'pink';

// Select options from [KEY, Arabic label, color] rows: the key is the stable API value, the row
// order is the display order, and the option id is derived from the field id and the key.
export const options = (
  fieldId: string,
  rows: readonly (readonly [string, string, Color])[],
) =>
  rows.map(([value, label, color], position) => ({
    id: v5(value, fieldId),
    value,
    label,
    color,
    position,
  }));

// The [KEY, label, color] rows of another select's options, so a field can offer the same list under ids
// of its own.
export const optionRows = (fieldOptions: readonly { value: string; label: string; color?: string }[] | null | undefined) =>
  (fieldOptions ?? []).map(({ value, label, color }) => [value, label, (color ?? 'gray') as Color] as const);

// Money in Egyptian pounds. With no format setting Twenty shows it short ("EGP 3M").
export const egp = {
  type: FieldType.CURRENCY,
  isNullable: true,
  defaultValue: { amountMicros: null, currencyCode: "'EGP'" },
} as const;

// A link to one record of `target`, stored in `<name>Id`, and its inverse list on the target. The description (what
// it links to, with an example record) is required: a field without a help line for the salesperson does not build.
export const manyToOne = (
  universalIdentifier: string,
  name: string,
  label: string,
  icon: string,
  description: string,
  target: { object: string; field: string },
  onDelete: OnDeleteAction = OnDeleteAction.SET_NULL,
): ObjectField => ({
  universalIdentifier,
  name,
  type: FieldType.RELATION,
  label,
  icon,
  description,
  relationTargetObjectMetadataUniversalIdentifier: target.object,
  relationTargetFieldMetadataUniversalIdentifier: target.field,
  universalSettings: { relationType: RelationType.MANY_TO_ONE, onDelete, joinColumnName: `${name}Id` },
});

export const oneToMany = (
  universalIdentifier: string,
  name: string,
  label: string,
  icon: string,
  description: string,
  target: { object: string; field: string },
): ObjectField => ({
  universalIdentifier,
  name,
  type: FieldType.RELATION,
  label,
  icon,
  description,
  relationTargetObjectMetadataUniversalIdentifier: target.object,
  relationTargetFieldMetadataUniversalIdentifier: target.field,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});

export const nullable = (
  universalIdentifier: string,
  name: string,
  type: FieldType.TEXT | FieldType.DATE_TIME,
  label: string,
  icon: string,
  description: string,
): ObjectField => ({
  universalIdentifier,
  name,
  type,
  label,
  icon,
  isNullable: true,
  defaultValue: null,
  description,
});

export const integer = (
  universalIdentifier: string,
  name: string,
  label: string,
  icon: string,
  description: string,
): ObjectField => ({
  universalIdentifier,
  name,
  type: FieldType.NUMBER,
  label,
  icon,
  isNullable: true,
  defaultValue: null,
  universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
  description,
});
