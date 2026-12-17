/* @license Enterprise */

import { type RecordGqlOperationFilter } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';
import {
  Brackets,
  NotBrackets,
  type ObjectLiteral,
  type WhereExpressionBuilder,
} from 'typeorm';

import { type FeatureFlagMap } from 'src/engine/core-modules/feature-flag/interfaces/feature-flag-map.interface';
import { type WorkspaceInternalContext } from 'src/engine/twenty-orm/interfaces/workspace-internal-context.interface';

import { GraphqlQueryFilterFieldParser } from 'src/engine/api/graphql/graphql-query-runner/graphql-query-parsers/graphql-query-filter/graphql-query-filter-field.parser';
import { isUserAuthContext } from 'src/engine/core-modules/auth/guards/is-user-auth-context.guard';
import { type WorkspaceAuthContext } from 'src/engine/core-modules/auth/types/workspace-auth-context.type';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';
import { buildRowLevelPermissionRecordFilter } from 'src/engine/twenty-orm/utils/build-row-level-permission-record-filter.util';
import { applyLinkRecordTargetPermissionPredicates } from 'src/engine/twenty-orm/utils/link-record-target-permissions.util';

type ApplyRowLevelPermissionPredicatesArgs<T extends ObjectLiteral> = {
  queryBuilder: WorkspaceSelectQueryBuilder<T>;
  objectMetadata: FlatObjectMetadata;
  internalContext: WorkspaceInternalContext;
  authContext: WorkspaceAuthContext;
  featureFlagMap: FeatureFlagMap;
};

type RowLevelPermissionInternalContext = Pick<
  WorkspaceInternalContext,
  | 'userWorkspaceRoleMap'
  | 'flatRowLevelPermissionPredicateMaps'
  | 'flatRowLevelPermissionPredicateGroupMaps'
  | 'flatFieldMetadataMaps'
>;

// The record filter the caller's role must match on the object, or null
// when the role has no row-level rules there.
export const getRowLevelPermissionRecordFilter = ({
  objectMetadata,
  internalContext,
  authContext,
}: {
  objectMetadata: FlatObjectMetadata;
  internalContext: RowLevelPermissionInternalContext;
  authContext: WorkspaceAuthContext;
}): RecordGqlOperationFilter | null => {
  const userWorkspaceId = isUserAuthContext(authContext)
    ? authContext.userWorkspaceId
    : undefined;
  const roleId = userWorkspaceId
    ? internalContext.userWorkspaceRoleMap[userWorkspaceId]
    : undefined;

  const recordFilter = buildRowLevelPermissionRecordFilter({
    flatRowLevelPermissionPredicateMaps:
      internalContext.flatRowLevelPermissionPredicateMaps,
    flatRowLevelPermissionPredicateGroupMaps:
      internalContext.flatRowLevelPermissionPredicateGroupMaps,
    flatFieldMetadataMaps: internalContext.flatFieldMetadataMaps,
    objectMetadata,
    roleId,
    workspaceMember: isUserAuthContext(authContext)
      ? authContext.workspaceMember
      : undefined,
  });

  if (!isDefined(recordFilter) || Object.keys(recordFilter).length === 0) {
    return null;
  }

  return recordFilter;
};

export const applyRowLevelPermissionPredicates = <T extends ObjectLiteral>({
  queryBuilder,
  objectMetadata,
  internalContext,
  authContext,
  featureFlagMap: _featureFlagMap,
}: ApplyRowLevelPermissionPredicatesArgs<T>): void => {
  const isUpdateOrDeleteQuery =
    queryBuilder.expressionMap.queryType === 'update' ||
    queryBuilder.expressionMap.queryType === 'soft-delete' ||
    queryBuilder.expressionMap.queryType === 'delete';

  // Not row-level rules, but enforced the same way and for the same queries.
  applyLinkRecordTargetPermissionPredicates({
    whereExpressionBuilder: queryBuilder,
    existingWhereCount: queryBuilder.expressionMap.wheres.length,
    objectMetadata,
    objectsPermissions: queryBuilder.objectRecordsPermissions,
    internalContext,
    useDirectTableReference: isUpdateOrDeleteQuery,
  });

  const recordFilter = getRowLevelPermissionRecordFilter({
    objectMetadata,
    internalContext,
    authContext,
  });

  if (!isDefined(recordFilter)) {
    return;
  }

  applyRecordFilterToWhereExpressionBuilder({
    whereExpressionBuilder: queryBuilder,
    // parseKeyFilter only uses the join surface, so widen back to
    // ObjectLiteral rather than threading the concrete T through it.
    outerQueryBuilder:
      queryBuilder as WorkspaceSelectQueryBuilder<ObjectLiteral>,
    objectMetadata,
    alias: objectMetadata.nameSingular,
    recordFilter,
    flatFieldMetadataMaps: internalContext.flatFieldMetadataMaps,
    useDirectTableReference: isUpdateOrDeleteQuery,
    isFirst: queryBuilder.expressionMap.wheres.length === 0,
  });
};

// Writes a record filter on the given alias into the given where clause.
// It goes through the field parser, not the condition parser, so a rule on
// a field the role cannot read still applies.
export const applyRecordFilterToWhereExpressionBuilder = ({
  whereExpressionBuilder,
  outerQueryBuilder,
  objectMetadata,
  alias,
  recordFilter,
  flatFieldMetadataMaps,
  useDirectTableReference = false,
  isFirst,
}: {
  whereExpressionBuilder: WhereExpressionBuilder;
  outerQueryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  objectMetadata: FlatObjectMetadata;
  alias: string;
  recordFilter: Record<string, unknown>;
  flatFieldMetadataMaps: WorkspaceInternalContext['flatFieldMetadataMaps'];
  useDirectTableReference?: boolean;
  isFirst: boolean;
}): void => {
  if (Object.keys(recordFilter).length === 0) {
    return;
  }

  const fieldParser = new GraphqlQueryFilterFieldParser(
    objectMetadata,
    flatFieldMetadataMaps,
  );

  const whereCondition = new Brackets((qb) => {
    Object.entries(recordFilter).forEach(([key, value], index) => {
      parseKeyFilter({
        queryBuilder: qb,
        outerQueryBuilder,
        objectNameSingular: alias,
        key,
        value,
        isFirst: index === 0,
        fieldParser,
        useDirectTableReference,
      });
    });
  });

  if (isFirst) {
    whereExpressionBuilder.where(whereCondition);
  } else {
    whereExpressionBuilder.andWhere(whereCondition);
  }
};

const parseKeyFilter = ({
  queryBuilder,
  outerQueryBuilder,
  objectNameSingular,
  key,
  value,
  isFirst,
  fieldParser,
  useDirectTableReference = false,
}: {
  queryBuilder: WhereExpressionBuilder;
  outerQueryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  objectNameSingular: string;
  key: string;
  // oxlint-disable-next-line @typescripttypescript/no-explicit-any
  value: any;
  isFirst: boolean;
  fieldParser: GraphqlQueryFilterFieldParser;
  useDirectTableReference?: boolean;
}): void => {
  switch (key) {
    case 'and': {
      const andWhereCondition = new Brackets((qb) => {
        value.forEach((filter: Record<string, unknown>, index: number) => {
          const whereCondition = new Brackets((qb2) => {
            Object.entries(filter).forEach(
              ([subFilterKey, subFilterValue], subIndex) => {
                parseKeyFilter({
                  queryBuilder: qb2,
                  outerQueryBuilder,
                  objectNameSingular,
                  key: subFilterKey,
                  value: subFilterValue,
                  isFirst: subIndex === 0,
                  fieldParser,
                  useDirectTableReference,
                });
              },
            );
          });

          if (index === 0) {
            qb.where(whereCondition);
          } else {
            qb.andWhere(whereCondition);
          }
        });
      });

      if (isFirst) {
        queryBuilder.where(andWhereCondition);
      } else {
        queryBuilder.andWhere(andWhereCondition);
      }
      break;
    }
    case 'or': {
      const orWhereCondition = new Brackets((qb) => {
        value.forEach((filter: Record<string, unknown>, index: number) => {
          const whereCondition = new Brackets((qb2) => {
            Object.entries(filter).forEach(
              ([subFilterKey, subFilterValue], subIndex) => {
                parseKeyFilter({
                  queryBuilder: qb2,
                  outerQueryBuilder,
                  objectNameSingular,
                  key: subFilterKey,
                  value: subFilterValue,
                  isFirst: subIndex === 0,
                  fieldParser,
                  useDirectTableReference,
                });
              },
            );
          });

          if (index === 0) {
            qb.where(whereCondition);
          } else {
            qb.orWhere(whereCondition);
          }
        });
      });

      if (isFirst) {
        queryBuilder.where(orWhereCondition);
      } else {
        queryBuilder.andWhere(orWhereCondition);
      }

      break;
    }
    case 'not': {
      const notWhereCondition = new NotBrackets((qb) => {
        Object.entries(value).forEach(
          ([subFilterKey, subFilterValue], subIndex) => {
            parseKeyFilter({
              queryBuilder: qb,
              outerQueryBuilder,
              objectNameSingular,
              key: subFilterKey,
              value: subFilterValue,
              isFirst: subIndex === 0,
              fieldParser,
              useDirectTableReference,
            });
          },
        );
      });

      if (isFirst) {
        queryBuilder.where(notWhereCondition);
      } else {
        queryBuilder.andWhere(notWhereCondition);
      }

      break;
    }
    default:
      fieldParser.parse(
        queryBuilder,
        outerQueryBuilder,
        objectNameSingular,
        key,
        value,
        isFirst,
        useDirectTableReference,
      );
      break;
  }
};
