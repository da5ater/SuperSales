import { ViewFilterOperand, ViewSortDirection } from 'twenty-sdk/define';

import { uid } from 'src/ids';

// The filter that makes a TABLE_WIDGET view list the rows linked to the record page it sits on. Twenty
// copies it into a row created with the table's "+" (buildRecordInputFromFilter), so that row is linked too.
export const onCurrentRecord = (viewId: string, fieldId: string) => ({
  universalIdentifier: uid(`${viewId}.filter.current`),
  fieldMetadataUniversalIdentifier: fieldId,
  operand: ViewFilterOperand.IS,
  value: JSON.stringify({ selectedRecordIds: [], isCurrentRecordSelected: true }),
});

export const filterIs = (viewId: string, fieldId: string, values: readonly string[]) => ({
  universalIdentifier: uid(`${viewId}.filter.${fieldId}`),
  fieldMetadataUniversalIdentifier: fieldId,
  operand: ViewFilterOperand.IS,
  value: [...values],
});

export const sortBy = (viewId: string, fieldId: string, direction: ViewSortDirection) => ({
  universalIdentifier: uid(`${viewId}.sort.${fieldId}`),
  fieldMetadataUniversalIdentifier: fieldId,
  direction,
});

// A view with more than one sort: Twenty applies them in creation order (#196). Keying each by its
// position recreates the sorts, in this order, whenever the order here changes.
export const sortsInOrder = (viewId: string, sorts: readonly (readonly [fieldId: string, direction: ViewSortDirection])[]) =>
  sorts.map(([fieldId, direction], position) => ({
    universalIdentifier: uid(`${viewId}.sort.${position}.${fieldId}`),
    fieldMetadataUniversalIdentifier: fieldId,
    direction,
  }));

// A variable row (B12) whose deal, call or variable is in the trash is hidden by the variable-rows job.
export const shownOnly = (viewId: string, fieldId: string) => ({
  universalIdentifier: uid(`${viewId}.filter.shown`),
  fieldMetadataUniversalIdentifier: fieldId,
  operand: ViewFilterOperand.IS,
  value: 'true',
});
