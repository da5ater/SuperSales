import { ViewType } from 'twenty-sdk/define';

import { uid } from 'src/ids';
import { columns } from 'src/views/columns';

// The fields of a record page's fields widget, in this order; a field left out is not shown there.
// Relations are left out: the record page shows each as a card.
export const fieldsView = (
  universalIdentifier: string,
  name: string,
  objectUniversalIdentifier: string,
  fieldIds: readonly string[],
) => ({
  universalIdentifier,
  name,
  objectUniversalIdentifier,
  type: ViewType.FIELDS_WIDGET,
  icon: 'IconList',
  fields: columns(universalIdentifier, fieldIds),
});

// A fields view in named groups (the record page shows each as a section), fields in group order.
export const groupedFieldsView = (
  universalIdentifier: string,
  name: string,
  objectUniversalIdentifier: string,
  groups: readonly (readonly [key: string, title: string, fieldIds: readonly string[]])[],
) => {
  const fieldIds = groups.flatMap(([, , ids]) => ids);
  const groupOf = (fieldId: string) => groups.find(([, , ids]) => ids.includes(fieldId))![0];
  return {
    ...fieldsView(universalIdentifier, name, objectUniversalIdentifier, fieldIds),
    fieldGroups: groups.map(([key, title], position) => ({ universalIdentifier: uid(`${universalIdentifier}.group.${key}`), name: title, position, isVisible: true })),
    fields: columns(universalIdentifier, fieldIds).map((column) => ({
      ...column,
      viewFieldGroupUniversalIdentifier: uid(`${universalIdentifier}.group.${groupOf(column.fieldMetadataUniversalIdentifier)}`),
    })),
  };
};
