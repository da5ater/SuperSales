import { ViewType } from 'twenty-sdk/define';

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
