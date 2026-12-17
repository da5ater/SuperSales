import { isDefined } from 'twenty-shared/utils';
import { type ObjectLiteral, type WhereExpressionBuilder } from 'typeorm';

import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import {
  PermissionsException,
  PermissionsExceptionCode,
  PermissionsExceptionMessage,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';
import {
  applyRecordFilterToWhereExpressionBuilder,
  getRowLevelPermissionRecordFilter,
} from 'src/engine/twenty-orm/utils/apply-row-level-permission-predicates.util';

// A relation filter only joins the target, it selects nothing from it, so
// the join permission check (which looks at selected columns) never runs.
// The filter still answers questions about the related rows, so it must
// follow the role's permissions on the target object itself.

export const validateRelationFilterTargetIsReadableOrThrow = ({
  outerQueryBuilder,
  targetObjectMetadata,
}: {
  outerQueryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  targetObjectMetadata: FlatObjectMetadata;
}): void => {
  if (outerQueryBuilder.shouldBypassPermissionChecks) {
    return;
  }

  if (
    outerQueryBuilder.objectRecordsPermissions?.[targetObjectMetadata.id]
      ?.canReadObjectRecords !== true
  ) {
    throw new PermissionsException(
      PermissionsExceptionMessage.PERMISSION_DENIED,
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  }
};

// ANDs the target's row-level rules into the relation's own brackets, on
// the join alias, so a related row the role cannot see behaves exactly
// like a related row that does not match (including under not).
export const applyRelationFilterTargetRowLevelPermissionPredicates = ({
  whereExpressionBuilder,
  outerQueryBuilder,
  targetObjectMetadata,
  joinAlias,
}: {
  whereExpressionBuilder: WhereExpressionBuilder;
  outerQueryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  targetObjectMetadata: FlatObjectMetadata;
  joinAlias: string;
}): void => {
  if (outerQueryBuilder.shouldBypassPermissionChecks) {
    return;
  }

  const recordFilter = getRowLevelPermissionRecordFilter({
    objectMetadata: targetObjectMetadata,
    internalContext: outerQueryBuilder.internalContext,
    authContext: outerQueryBuilder.authContext,
  });

  if (!isDefined(recordFilter)) {
    return;
  }

  applyRecordFilterToWhereExpressionBuilder({
    whereExpressionBuilder,
    outerQueryBuilder,
    objectMetadata: targetObjectMetadata,
    alias: joinAlias,
    recordFilter,
    flatFieldMetadataMaps:
      outerQueryBuilder.internalContext.flatFieldMetadataMaps,
    isFirst: false,
  });
};

// A sort through a relation orders rows by the related rows' values, which
// answers the same questions a filter does. A sort expression can't carry
// row-level rules the way a filter's brackets do, so it is refused when the
// role can't read the target or has row-level rules on it.
export const validateRelationSortTargetOrThrow = ({
  outerQueryBuilder,
  targetObjectMetadata,
}: {
  outerQueryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  targetObjectMetadata: FlatObjectMetadata;
}): void => {
  if (outerQueryBuilder.shouldBypassPermissionChecks) {
    return;
  }

  validateRelationFilterTargetIsReadableOrThrow({
    outerQueryBuilder,
    targetObjectMetadata,
  });

  const recordFilter = getRowLevelPermissionRecordFilter({
    objectMetadata: targetObjectMetadata,
    internalContext: outerQueryBuilder.internalContext,
    authContext: outerQueryBuilder.authContext,
  });

  if (isDefined(recordFilter)) {
    throw new PermissionsException(
      PermissionsExceptionMessage.PERMISSION_DENIED,
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  }
};
