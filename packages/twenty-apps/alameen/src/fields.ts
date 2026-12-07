import { FieldType, type defineObject } from 'twenty-sdk/define';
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
    icon: 'IconCalendar',
    isNullable: false,
    defaultValue: 'now',
  },
  {
    universalIdentifier: ids.updatedAt,
    name: 'updatedAt',
    type: FieldType.DATE_TIME,
    label: 'آخر تعديل',
    icon: 'IconCalendarClock',
    isNullable: false,
    defaultValue: 'now',
  },
  {
    universalIdentifier: ids.deletedAt,
    name: 'deletedAt',
    type: FieldType.DATE_TIME,
    label: 'تاريخ الحذف',
    icon: 'IconCalendarClock',
    isNullable: true,
    defaultValue: null,
  },
  {
    universalIdentifier: ids.createdBy,
    name: 'createdBy',
    type: FieldType.ACTOR,
    label: 'سجّله',
    icon: 'IconCreativeCommonsSa',
    isNullable: false,
    defaultValue: { name: "''", source: "'MANUAL'" },
  },
  {
    universalIdentifier: ids.updatedBy,
    name: 'updatedBy',
    type: FieldType.ACTOR,
    label: 'آخر من عدّل',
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

// Money in Egyptian pounds. With no format setting Twenty shows it short ("EGP 3M").
export const egp = {
  type: FieldType.CURRENCY,
  isNullable: true,
  defaultValue: { amountMicros: null, currencyCode: "'EGP'" },
} as const;
