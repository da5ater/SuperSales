import { AggregateOperations } from 'twenty-sdk/define';

import { uid } from 'src/ids';

// Table columns from field ids, in order; each column's id is derived from the view key and field.
export const columns = (viewKey: string, fieldIds: readonly string[], size = 160) =>
  fieldIds.map((fieldMetadataUniversalIdentifier, position) => ({
    universalIdentifier: uid(`${viewKey}.column.${fieldMetadataUniversalIdentifier}`),
    fieldMetadataUniversalIdentifier,
    position,
    isVisible: true,
    size,
  }));

// A kanban's columns: one per option of the grouping select, in the option order, then the empty value
// hidden. Twenty computes no groups for an app's view, so the view lists them all.
export const kanbanGroups = (viewKey: string, values: readonly string[]) => [
  ...values.map((fieldValue, position) => ({ universalIdentifier: uid(`${viewKey}.group.${fieldValue}`), fieldValue, position, isVisible: true })),
  { universalIdentifier: uid(`${viewKey}.group.empty`), fieldValue: '', position: values.length, isVisible: false },
];

// The same columns with a SUM in the table footer under each of `summed`.
export const withSum = (cols: ReturnType<typeof columns>, summed: readonly string[]) =>
  cols.map((column) => (summed.includes(column.fieldMetadataUniversalIdentifier) ? { ...column, aggregateOperation: AggregateOperations.SUM } : column));

// The same columns with a COUNT of the rows in the table footer under each of `counted`.
export const withCount = (cols: ReturnType<typeof columns>, counted: readonly string[]) =>
  cols.map((column) => (counted.includes(column.fieldMetadataUniversalIdentifier) ? { ...column, aggregateOperation: AggregateOperations.COUNT } : column));
