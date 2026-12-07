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
