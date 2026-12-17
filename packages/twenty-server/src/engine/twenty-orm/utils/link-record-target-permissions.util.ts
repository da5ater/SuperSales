import { STANDARD_OBJECTS } from 'twenty-shared/metadata';
import { type ObjectsPermissions, RelationType } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';
import {
  Brackets,
  type ObjectLiteral,
  type WhereExpressionBuilder,
} from 'typeorm';

import { type WorkspaceInternalContext } from 'src/engine/twenty-orm/interfaces/workspace-internal-context.interface';

import { getFlatFieldsFromFlatObjectMetadata } from 'src/engine/api/graphql/workspace-schema-builder/utils/get-flat-fields-for-flat-object-metadata.util';
import { computeMorphOrRelationFieldJoinColumnName } from 'src/engine/metadata-modules/field-metadata/utils/compute-morph-or-relation-field-join-column-name.util';
import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';

// Attachments, note and task links and history rows are system objects
// every role reads in full, yet each row belongs to another record through
// its target<Object>Id columns: a file on a deal, a note linked to a deal,
// the deal's history. A role sees such a row only when every record it
// points at is of an object the role can read. Row-level rules on a target
// can't be checked from a column alone, so a target object the role has
// row-level rules on counts as unreadable here (fail closed).

const LINK_OBJECT_UNIVERSAL_IDENTIFIERS = new Set<string>([
  STANDARD_OBJECTS.attachment.universalIdentifier,
  STANDARD_OBJECTS.noteTarget.universalIdentifier,
  STANDARD_OBJECTS.taskTarget.universalIdentifier,
  STANDARD_OBJECTS.timelineActivity.universalIdentifier,
]);

const TARGET_FIELD_NAME_PREFIX = 'target';

type LinkRecordInternalContext = Pick<
  WorkspaceInternalContext,
  'flatObjectMetadataMaps' | 'flatFieldMetadataMaps'
>;

type LinkRecordPermissionsArgs = {
  objectMetadata: FlatObjectMetadata;
  objectsPermissions: ObjectsPermissions | undefined;
  internalContext: LinkRecordInternalContext;
};

export const isLinkObject = (objectMetadata: FlatObjectMetadata): boolean =>
  LINK_OBJECT_UNIVERSAL_IDENTIFIERS.has(objectMetadata.universalIdentifier);

const isTargetObjectFullyReadable = (
  targetObjectMetadataId: string,
  { objectsPermissions, internalContext }: LinkRecordPermissionsArgs,
): boolean => {
  const targetObjectMetadata = findFlatEntityByIdInFlatEntityMaps({
    flatEntityId: targetObjectMetadataId,
    flatEntityMaps: internalContext.flatObjectMetadataMaps,
  });
  const targetPermissions = isDefined(targetObjectMetadata)
    ? objectsPermissions?.[targetObjectMetadata.id]
    : undefined;

  return (
    targetPermissions?.canReadObjectRecords === true &&
    (targetPermissions.rowLevelPermissionPredicates ?? []).length === 0
  );
};

// The target<Object>Id columns of a link object that point at an object
// the role may not read in full. Empty for any other object.
export const getUnreadableTargetJoinColumnNames = (
  args: LinkRecordPermissionsArgs,
): string[] => {
  if (!isLinkObject(args.objectMetadata)) {
    return [];
  }

  return getFlatFieldsFromFlatObjectMetadata(
    args.objectMetadata,
    args.internalContext.flatFieldMetadataMaps,
  )
    .filter(
      (field) =>
        field.name.startsWith(TARGET_FIELD_NAME_PREFIX) &&
        isDefined(field.relationTargetObjectMetadataId) &&
        (field.settings as { relationType?: RelationType } | null)
          ?.relationType === RelationType.MANY_TO_ONE &&
        !isTargetObjectFullyReadable(
          field.relationTargetObjectMetadataId,
          args,
        ),
    )
    .map((field) => computeMorphOrRelationFieldJoinColumnName(field));
};

// ANDs "<column> IS NULL" for each unreadable target into a read, update,
// soft delete or delete of a link object, next to the row-level rules.
export const applyLinkRecordTargetPermissionPredicates = ({
  whereExpressionBuilder,
  existingWhereCount,
  useDirectTableReference,
  ...args
}: LinkRecordPermissionsArgs & {
  whereExpressionBuilder: WhereExpressionBuilder;
  existingWhereCount: number;
  useDirectTableReference: boolean;
}): void => {
  const columnNames = getUnreadableTargetJoinColumnNames(args);

  if (columnNames.length === 0) {
    return;
  }

  const condition = columnNames
    .map((columnName) =>
      useDirectTableReference
        ? `"${columnName}" IS NULL`
        : `"${args.objectMetadata.nameSingular}"."${columnName}" IS NULL`,
    )
    .join(' AND ');

  // Bracketed so a top-level OR already on the builder can't bypass it.
  const bracketedCondition = new Brackets((qb) => qb.where(condition));

  if (existingWhereCount === 0) {
    whereExpressionBuilder.where(bracketedCondition);
  } else {
    whereExpressionBuilder.andWhere(bracketedCondition);
  }
};

// The same rule for a record already in memory (a live event).
export const isLinkRecordReadable = ({
  record,
  ...args
}: LinkRecordPermissionsArgs & {
  record: ObjectLiteral | null | undefined;
}): boolean =>
  !isDefined(record) ||
  getUnreadableTargetJoinColumnNames(args).every(
    (columnName) => !isDefined(record[columnName]),
  );
