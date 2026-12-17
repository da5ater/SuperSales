import { STANDARD_OBJECTS } from 'twenty-shared/metadata';
import { type ObjectsPermissions } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';

import { type WorkspaceInternalContext } from 'src/engine/twenty-orm/interfaces/workspace-internal-context.interface';

import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { buildFieldMapsFromFlatObjectMetadata } from 'src/engine/metadata-modules/flat-field-metadata/utils/build-field-maps-from-flat-object-metadata.util';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import {
  PermissionsException,
  PermissionsExceptionCode,
  PermissionsExceptionMessage,
} from 'src/engine/metadata-modules/permissions/permissions.exception';

// timelineActivity is a system object every role reads in full, but its
// properties.diff holds the before/after values of the fields of another
// object. Each diff key is a field name (or a relation join column) of
// that object, so a role sees only the keys of fields it can read there.
// A "linked-note.*" or "linked-task.*" row also caches the linked record's
// title in linkedRecordCachedName: it goes with the diff when the role can't
// see that record.

type TimelineActivityInternalContext = Pick<
  WorkspaceInternalContext,
  'flatObjectMetadataMaps' | 'flatFieldMetadataMaps' | 'objectIdByNameSingular'
>;

export type TimelineActivityRecord = {
  name?: unknown;
  linkedObjectMetadataId?: unknown;
  linkedRecordCachedName?: unknown;
  properties?: unknown;
};

const LINKED_ACTIVITY_NAME_PREFIX = 'linked-';

export const isTimelineActivityObject = (objectMetadata: FlatObjectMetadata) =>
  objectMetadata.universalIdentifier ===
  STANDARD_OBJECTS.timelineActivity.universalIdentifier;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// A row read without its name may still be a linked one: whose record it
// caches is then resolved from the stored row, or the title is dropped.
export const hasLinkedRecordCachedName = (record: TimelineActivityRecord) =>
  isDefined(record.linkedRecordCachedName) &&
  (typeof record.name !== 'string' ||
    record.name.startsWith(LINKED_ACTIVITY_NAME_PREFIX));

// "<objectSingular>.<action>" names the object whose fields the diff holds;
// "linked-note.<action>" and "linked-task.<action>" store it as
// linkedObjectMetadataId.
export const getDiffObjectMetadataId = (
  record: TimelineActivityRecord,
  objectIdByNameSingular: Record<string, string>,
): string | undefined => {
  if (typeof record.name !== 'string') {
    return undefined;
  }

  if (record.name.startsWith(LINKED_ACTIVITY_NAME_PREFIX)) {
    return typeof record.linkedObjectMetadataId === 'string'
      ? record.linkedObjectMetadataId
      : undefined;
  }

  const [objectNameSingular] = record.name.split('.');

  return objectIdByNameSingular[objectNameSingular];
};

const getHiddenDiffKeys = ({
  diffObjectMetadataId,
  objectsPermissions,
  internalContext,
}: {
  diffObjectMetadataId: string;
  objectsPermissions: ObjectsPermissions;
  internalContext: TimelineActivityInternalContext;
}): Set<string> | 'all' => {
  const permissions = objectsPermissions[diffObjectMetadataId];
  const diffObjectMetadata = findFlatEntityByIdInFlatEntityMaps({
    flatEntityId: diffObjectMetadataId,
    flatEntityMaps: internalContext.flatObjectMetadataMaps,
  });

  if (!permissions?.canReadObjectRecords || !isDefined(diffObjectMetadata)) {
    return 'all';
  }

  const hiddenFieldIds = new Set(
    Object.entries(permissions.restrictedFields ?? {})
      .filter(([, fieldPermissions]) => fieldPermissions.canRead === false)
      .map(([fieldMetadataId]) => fieldMetadataId),
  );

  if (hiddenFieldIds.size === 0) {
    return new Set();
  }

  const { fieldIdByName, fieldIdByJoinColumnName } =
    buildFieldMapsFromFlatObjectMetadata(
      internalContext.flatFieldMetadataMaps,
      diffObjectMetadata,
    );

  return new Set(
    [
      ...Object.entries(fieldIdByName),
      ...Object.entries(fieldIdByJoinColumnName),
    ]
      .filter(([, fieldMetadataId]) => hiddenFieldIds.has(fieldMetadataId))
      .map(([diffKey]) => diffKey),
  );
};

export const stripHiddenFieldsFromTimelineActivities = <TResult>({
  result,
  objectMetadata,
  objectsPermissions,
  shouldBypassPermissionChecks,
  internalContext,
  getDiffObjectMetadataIdOfRecord = (record) =>
    getDiffObjectMetadataId(record, internalContext.objectIdByNameSingular),
}: {
  result: TResult;
  objectMetadata: FlatObjectMetadata;
  objectsPermissions: ObjectsPermissions;
  shouldBypassPermissionChecks: boolean;
  internalContext: TimelineActivityInternalContext;
  // Returns undefined to drop the record's whole diff.
  getDiffObjectMetadataIdOfRecord?: (
    record: TimelineActivityRecord,
  ) => string | undefined;
}): TResult => {
  if (
    shouldBypassPermissionChecks ||
    !isTimelineActivityObject(objectMetadata) ||
    !isDefined(result)
  ) {
    return result;
  }

  const hiddenDiffKeysByObjectId = new Map<string, Set<string> | 'all'>();

  const getHiddenDiffKeysOfRecord = (
    record: TimelineActivityRecord,
  ): Set<string> | 'all' => {
    const diffObjectMetadataId = getDiffObjectMetadataIdOfRecord(record);

    if (!isDefined(diffObjectMetadataId)) {
      return 'all';
    }

    const hiddenDiffKeys =
      hiddenDiffKeysByObjectId.get(diffObjectMetadataId) ??
      getHiddenDiffKeys({
        diffObjectMetadataId,
        objectsPermissions,
        internalContext,
      });

    hiddenDiffKeysByObjectId.set(diffObjectMetadataId, hiddenDiffKeys);

    return hiddenDiffKeys;
  };

  const stripLinkedRecordCachedName = (
    record: Record<string, unknown>,
  ): Record<string, unknown> =>
    hasLinkedRecordCachedName(record) &&
    getHiddenDiffKeysOfRecord(record) === 'all'
      ? { ...record, linkedRecordCachedName: null }
      : record;

  const stripRecord = (unstrippedRecord: unknown): unknown => {
    if (!isPlainObject(unstrippedRecord)) {
      return unstrippedRecord;
    }

    const record = stripLinkedRecordCachedName(unstrippedRecord);

    if (!isPlainObject(record.properties)) {
      return record;
    }

    const { diff, ...otherProperties } = record.properties;

    if (!isDefined(diff)) {
      return record;
    }

    const hiddenDiffKeys = getHiddenDiffKeysOfRecord(record);

    if (hiddenDiffKeys === 'all' || !isPlainObject(diff)) {
      return { ...record, properties: otherProperties };
    }

    if (!Object.keys(diff).some((diffKey) => hiddenDiffKeys.has(diffKey))) {
      return record;
    }

    return {
      ...record,
      properties: {
        ...otherProperties,
        diff: Object.fromEntries(
          Object.entries(diff).filter(
            ([diffKey]) => !hiddenDiffKeys.has(diffKey),
          ),
        ),
      },
    };
  };

  return (
    Array.isArray(result) ? result.map(stripRecord) : stripRecord(result)
  ) as TResult;
};

// Raw rows skip the stripping above, so a permission-checked query may not
// read timeline activity records raw (group by with records does).
export const validateTimelineActivitiesAreNotReadRawOrThrow = ({
  objectMetadata,
  shouldBypassPermissionChecks,
}: {
  objectMetadata: FlatObjectMetadata;
  shouldBypassPermissionChecks: boolean;
}): void => {
  if (
    shouldBypassPermissionChecks ||
    !isTimelineActivityObject(objectMetadata)
  ) {
    return;
  }

  throw new PermissionsException(
    PermissionsExceptionMessage.PERMISSION_DENIED,
    PermissionsExceptionCode.PERMISSION_DENIED,
  );
};
