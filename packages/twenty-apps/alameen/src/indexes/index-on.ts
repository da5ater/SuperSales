import { uid } from 'src/ids';

type Column = string | { field: string; subFieldName: string };

// An index config on one object's columns. A field id indexes the field (a MANY_TO_ONE relation
// indexes its join column); { field, subFieldName } indexes one column of a composite field.
export const indexOn = (
  object: { object: string },
  key: string,
  columns: readonly Column[],
  isUnique = false,
) => ({
  universalIdentifier: uid(`index.${key}`),
  objectUniversalIdentifier: object.object,
  isUnique,
  fields: columns.map((column) => {
    const { field, subFieldName } =
      typeof column === 'string' ? { field: column, subFieldName: undefined } : column;

    return {
      universalIdentifier: uid(`index.${key}.${field}.${subFieldName ?? ''}`),
      fieldUniversalIdentifier: field,
      ...(subFieldName ? { subFieldName } : {}),
    };
  }),
});
