import { capitalize, isDefined } from 'twenty-shared/utils';
import { type ObjectLiteral, type QueryRunner } from 'typeorm';

import { type WorkspaceInternalContext } from 'src/engine/twenty-orm/interfaces/workspace-internal-context.interface';

import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { buildFieldMapsFromFlatObjectMetadata } from 'src/engine/metadata-modules/flat-field-metadata/utils/build-field-maps-from-flat-object-metadata.util';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { type GlobalWorkspaceDataSource } from 'src/engine/twenty-orm/global-workspace-datasource/global-workspace-datasource';
import { WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';
import { getRowLevelPermissionRecordFilter } from 'src/engine/twenty-orm/utils/apply-row-level-permission-predicates.util';
import {
  hasLinkedRecordCachedName,
  isTimelineActivityObject,
  stripHiddenFieldsFromTimelineActivities,
  type TimelineActivityRecord,
} from 'src/engine/twenty-orm/utils/strip-hidden-fields-from-timeline-activities.util';

// A history row's properties.diff holds the before/after values of another
// record. A permission-checked read keeps a diff only when the role's
// row-level rules let it see that record, and then only the keys of fields
// it can read. Whose record a diff holds is read from the stored row, not
// from the caller's selection: a caller that leaves out name or the target
// columns must neither lose the diff nor slip past the row-level check.

const LINKED_ACTIVITY_NAME_PREFIX = 'linked-';

const TIMELINE_ACTIVITY_DIFF_SOURCE_COLUMN_NAMES = [
  'id',
  'name',
  'linkedObjectMetadataId',
  'linkedRecordId',
];

// The relation columns of timelineActivity that point at the record a row
// belongs to are all named target<Object>Id.
const TARGET_COLUMN_NAME_PREFIX = 'target';

type DiffSource = {
  diffObjectMetadataId?: string;
  diffRecordId?: string;
};

type CreateSelectQueryBuilder = (args: {
  objectNameSingular: string;
  shouldBypassPermissionChecks: boolean;
}) => WorkspaceSelectQueryBuilder<ObjectLiteral>;

export type TimelineActivityReadPermissionQueries = {
  findTimelineActivityDiffSources: (
    timelineActivityIds: string[],
  ) => Promise<Record<string, unknown>[]>;
  findReadableRecordIds: (
    objectMetadata: FlatObjectMetadata,
    recordIds: string[],
  ) => Promise<string[]>;
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const unique = (values: string[]): string[] => [...new Set(values)];

// "<objectSingular>.<action>" rows diff the record in
// target<ObjectSingular>Id; "linked-note.<action>" and
// "linked-task.<action>" rows diff linkedRecordId of linkedObjectMetadataId.
const getDiffSource = (
  row: Record<string, unknown>,
  objectIdByNameSingular: Record<string, string>,
): DiffSource => {
  const name = asString(row.name);

  if (!isDefined(name)) {
    return {};
  }

  if (name.startsWith(LINKED_ACTIVITY_NAME_PREFIX)) {
    return {
      diffObjectMetadataId: asString(row.linkedObjectMetadataId),
      diffRecordId: asString(row.linkedRecordId),
    };
  }

  const [objectNameSingular] = name.split('.');

  return {
    diffObjectMetadataId: objectIdByNameSingular[objectNameSingular],
    diffRecordId: asString(
      row[`${TARGET_COLUMN_NAME_PREFIX}${capitalize(objectNameSingular)}Id`],
    ),
  };
};

const createWorkspaceSelectQueryBuilderFrom =
  (
    queryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>,
    queryRunner: QueryRunner | undefined,
  ) =>
  ({
    objectNameSingular,
    shouldBypassPermissionChecks,
  }: {
    objectNameSingular: string;
    shouldBypassPermissionChecks: boolean;
  }): WorkspaceSelectQueryBuilder<ObjectLiteral> => {
    // Same workspace data source and query runner (and so transaction) as
    // the read being checked, the way WorkspaceEntityManager builds one.
    const selectQueryBuilder = (
      queryBuilder.connection as unknown as GlobalWorkspaceDataSource
    ).createQueryBuilder(objectNameSingular, objectNameSingular, queryRunner, {
      calledByWorkspaceEntityManager: true,
    });

    return new WorkspaceSelectQueryBuilder(
      selectQueryBuilder,
      queryBuilder.objectRecordsPermissions,
      queryBuilder.internalContext,
      shouldBypassPermissionChecks,
      queryBuilder.authContext,
      queryBuilder.featureFlagMap,
    );
  };

export const createTimelineActivityReadPermissionQueries = ({
  timelineActivityObjectMetadata,
  flatFieldMetadataMaps,
  createSelectQueryBuilder,
}: {
  timelineActivityObjectMetadata: FlatObjectMetadata;
  flatFieldMetadataMaps: WorkspaceInternalContext['flatFieldMetadataMaps'];
  createSelectQueryBuilder: CreateSelectQueryBuilder;
}): TimelineActivityReadPermissionQueries => ({
  findTimelineActivityDiffSources: async (timelineActivityIds) => {
    const alias = timelineActivityObjectMetadata.nameSingular;

    const { fieldIdByJoinColumnName } = buildFieldMapsFromFlatObjectMetadata(
      flatFieldMetadataMaps,
      timelineActivityObjectMetadata,
    );

    const columnNames = [
      ...TIMELINE_ACTIVITY_DIFF_SOURCE_COLUMN_NAMES,
      ...Object.keys(fieldIdByJoinColumnName).filter((joinColumnName) =>
        joinColumnName.startsWith(TARGET_COLUMN_NAME_PREFIX),
      ),
    ];

    // Bypasses permissions: it reads only the columns that say whose
    // record each row diffs, for rows the caller has already read.
    const queryBuilder = createSelectQueryBuilder({
      objectNameSingular: alias,
      shouldBypassPermissionChecks: true,
    });

    columnNames.forEach((columnName, index) => {
      const selection = `"${alias}"."${columnName}"`;

      if (index === 0) {
        queryBuilder.select(selection, columnName);
      } else {
        queryBuilder.addSelect(selection, columnName);
      }
    });

    return queryBuilder
      .where(`"${alias}"."id" IN (:...timelineActivityIds)`, {
        timelineActivityIds,
      })
      .withDeleted()
      .getRawMany<Record<string, unknown>>();
  },
  findReadableRecordIds: async (objectMetadata, recordIds) => {
    const alias = objectMetadata.nameSingular;

    // Checked with the caller's permissions: the builder adds the role's
    // row-level predicates to this query.
    const rows = await createSelectQueryBuilder({
      objectNameSingular: alias,
      shouldBypassPermissionChecks: false,
    })
      .select(`"${alias}"."id"`, 'id')
      .where(`"${alias}"."id" IN (:...recordIds)`, { recordIds })
      .withDeleted()
      .getRawMany<{ id: string }>();

    return rows.map((row) => row.id);
  },
});

export const applyTimelineActivityReadPermissions = async <TResult>({
  result,
  objectMetadata,
  queryBuilder,
  queryRunner,
  queries,
}: {
  result: TResult;
  objectMetadata: FlatObjectMetadata;
  queryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  // The read's own query runner, protected on the builder.
  queryRunner?: QueryRunner;
  queries?: TimelineActivityReadPermissionQueries;
}): Promise<TResult> => {
  if (
    queryBuilder.shouldBypassPermissionChecks ||
    !isTimelineActivityObject(objectMetadata) ||
    !isDefined(result)
  ) {
    return result;
  }

  // Rows whose diff or cached linked title depends on whose record they hold.
  const recordsWithDiff = (Array.isArray(result) ? result : [result]).filter(
    (record): record is TimelineActivityRecord & Record<string, unknown> =>
      isPlainObject(record) &&
      ((isPlainObject(record.properties) &&
        isDefined(record.properties.diff)) ||
        hasLinkedRecordCachedName(record)),
  );

  if (recordsWithDiff.length === 0) {
    return result;
  }

  const { internalContext, authContext, objectRecordsPermissions } =
    queryBuilder;

  const readPermissionQueries =
    queries ??
    createTimelineActivityReadPermissionQueries({
      timelineActivityObjectMetadata: objectMetadata,
      flatFieldMetadataMaps: internalContext.flatFieldMetadataMaps,
      createSelectQueryBuilder: createWorkspaceSelectQueryBuilderFrom(
        queryBuilder,
        queryRunner,
      ),
    });

  const selectedIds = unique(
    recordsWithDiff.map((record) => asString(record.id)).filter(isDefined),
  );

  const storedRows =
    selectedIds.length > 0
      ? await readPermissionQueries.findTimelineActivityDiffSources(selectedIds)
      : [];

  const storedRowById = new Map(
    storedRows.map((storedRow) => [asString(storedRow.id), storedRow]),
  );

  const diffSourceByRecord = new Map<unknown, DiffSource>(
    recordsWithDiff.map((record) => {
      const id = asString(record.id);

      if (!isDefined(id)) {
        // Without the id the stored row cannot be found: the selected name
        // still names the object, but the diffed record stays unknown, so
        // an object with row-level rules for the role loses the diff.
        return [
          record,
          {
            diffObjectMetadataId: getDiffSource(
              record,
              internalContext.objectIdByNameSingular,
            ).diffObjectMetadataId,
          },
        ];
      }

      const storedRow = storedRowById.get(id);

      return [
        record,
        isDefined(storedRow)
          ? getDiffSource(storedRow, internalContext.objectIdByNameSingular)
          : {},
      ];
    }),
  );

  const diffSources = [...diffSourceByRecord.values()];

  const readableRecordIdsByObjectId = new Map<string, Set<string>>();

  for (const diffObjectMetadataId of unique(
    diffSources
      .map((diffSource) => diffSource.diffObjectMetadataId)
      .filter(isDefined),
  )) {
    const diffObjectMetadata = findFlatEntityByIdInFlatEntityMaps({
      flatEntityId: diffObjectMetadataId,
      flatEntityMaps: internalContext.flatObjectMetadataMaps,
    });

    // The field strip drops the whole diff of these anyway.
    if (
      !isDefined(diffObjectMetadata) ||
      objectRecordsPermissions?.[diffObjectMetadataId]?.canReadObjectRecords !==
        true
    ) {
      continue;
    }

    const recordFilter = getRowLevelPermissionRecordFilter({
      objectMetadata: diffObjectMetadata,
      internalContext,
      authContext,
    });

    if (!isDefined(recordFilter)) {
      continue;
    }

    const diffRecordIds = unique(
      diffSources
        .filter(
          (diffSource) =>
            diffSource.diffObjectMetadataId === diffObjectMetadataId,
        )
        .map((diffSource) => diffSource.diffRecordId)
        .filter(isDefined),
    );

    readableRecordIdsByObjectId.set(
      diffObjectMetadataId,
      new Set(
        diffRecordIds.length > 0
          ? await readPermissionQueries.findReadableRecordIds(
              diffObjectMetadata,
              diffRecordIds,
            )
          : [],
      ),
    );
  }

  return stripHiddenFieldsFromTimelineActivities({
    result,
    objectMetadata,
    objectsPermissions: objectRecordsPermissions,
    shouldBypassPermissionChecks: false,
    internalContext,
    getDiffObjectMetadataIdOfRecord: (record) => {
      const { diffObjectMetadataId, diffRecordId } =
        diffSourceByRecord.get(record) ?? {};

      if (!isDefined(diffObjectMetadataId)) {
        return undefined;
      }

      const readableRecordIds =
        readableRecordIdsByObjectId.get(diffObjectMetadataId);

      if (!isDefined(readableRecordIds)) {
        return diffObjectMetadataId;
      }

      return isDefined(diffRecordId) && readableRecordIds.has(diffRecordId)
        ? diffObjectMetadataId
        : undefined;
    },
  });
};
