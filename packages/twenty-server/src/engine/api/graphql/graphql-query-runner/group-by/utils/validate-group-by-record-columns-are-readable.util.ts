import { type ObjectLiteral } from 'typeorm';

import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { validateOperationIsPermittedOrThrow } from 'src/engine/twenty-orm/repository/permissions.utils';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';

// Group by with records reads its records through a subquery, and the
// query builder skips its own select check for subqueries, so the record
// columns are checked against the role here before the query runs.
export const validateGroupByRecordColumnsAreReadableOrThrow = ({
  queryBuilder,
  flatObjectMetadata,
  columnNames,
}: {
  queryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  flatObjectMetadata: FlatObjectMetadata;
  columnNames: string[];
}): void => {
  if (queryBuilder.shouldBypassPermissionChecks) {
    return;
  }

  validateOperationIsPermittedOrThrow({
    entityName: flatObjectMetadata.nameSingular,
    operationType: 'select',
    objectsPermissions: queryBuilder.objectRecordsPermissions,
    flatObjectMetadataMaps: queryBuilder.internalContext.flatObjectMetadataMaps,
    flatFieldMetadataMaps: queryBuilder.internalContext.flatFieldMetadataMaps,
    objectIdByNameSingular: queryBuilder.internalContext.objectIdByNameSingular,
    selectedColumns: columnNames,
    allFieldsSelected: false,
    updatedColumns: [],
  });
};
