import { STANDARD_OBJECTS } from 'twenty-shared/metadata';
import { isDefined } from 'twenty-shared/utils';
import { type ObjectLiteral } from 'typeorm';

import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import {
  PermissionsException,
  PermissionsExceptionCode,
  PermissionsExceptionMessage,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';

type FieldInQuery = {
  queryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  flatObjectMetadata: FlatObjectMetadata;
  fieldMetadataId: string | undefined;
  fieldName: string;
};

// A filter or sort on a field answers questions about its value, so a role
// may only filter or sort on fields it can read. timelineActivity.properties
// holds the before/after values of every changed field, hidden ones
// included, and linkedRecordCachedName the title of a linked note or task
// the role may not see, so no permission-checked query may filter, sort or
// group on either.
const TIMELINE_ACTIVITY_UNFILTERABLE_FIELD_NAMES = [
  'properties',
  'linkedRecordCachedName',
];

export const isFieldReadableInQuery = ({
  queryBuilder,
  flatObjectMetadata,
  fieldMetadataId,
  fieldName,
}: FieldInQuery): boolean => {
  if (queryBuilder.shouldBypassPermissionChecks) {
    return true;
  }

  const isTimelineActivityProperties =
    flatObjectMetadata.universalIdentifier ===
      STANDARD_OBJECTS.timelineActivity.universalIdentifier &&
    TIMELINE_ACTIVITY_UNFILTERABLE_FIELD_NAMES.includes(fieldName);

  const isHiddenFromRole =
    isDefined(fieldMetadataId) &&
    queryBuilder.objectRecordsPermissions?.[flatObjectMetadata.id]
      ?.restrictedFields?.[fieldMetadataId]?.canRead === false;

  return !isTimelineActivityProperties && !isHiddenFromRole;
};

export const validateFieldIsReadableInQueryOrThrow = (
  fieldInQuery: FieldInQuery,
): void => {
  if (!isFieldReadableInQuery(fieldInQuery)) {
    throw new PermissionsException(
      PermissionsExceptionMessage.PERMISSION_DENIED,
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  }
};

// For filters the server builds itself (a view's saved filters and search
// text), which leave out unreadable fields instead of refusing the query.
export const isFieldMetadataIdReadableInQuery = ({
  queryBuilder,
  fieldMetadataId,
}: {
  queryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  fieldMetadataId: string;
}): boolean => {
  if (queryBuilder.shouldBypassPermissionChecks) {
    return true;
  }

  const { flatObjectMetadataMaps, flatFieldMetadataMaps } =
    queryBuilder.internalContext;

  const flatFieldMetadata = findFlatEntityByIdInFlatEntityMaps({
    flatEntityId: fieldMetadataId,
    flatEntityMaps: flatFieldMetadataMaps,
  });

  const flatObjectMetadata = isDefined(flatFieldMetadata)
    ? findFlatEntityByIdInFlatEntityMaps({
        flatEntityId: flatFieldMetadata.objectMetadataId,
        flatEntityMaps: flatObjectMetadataMaps,
      })
    : undefined;

  return (
    isDefined(flatFieldMetadata) &&
    isDefined(flatObjectMetadata) &&
    isFieldReadableInQuery({
      queryBuilder,
      flatObjectMetadata,
      fieldMetadataId,
      fieldName: flatFieldMetadata.name,
    })
  );
};
