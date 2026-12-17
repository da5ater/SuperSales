import { STANDARD_OBJECTS } from 'twenty-shared/metadata';
import { isDefined } from 'twenty-shared/utils';
import { type ObjectLiteral } from 'typeorm';

import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import {
  PermissionsException,
  PermissionsExceptionCode,
  PermissionsExceptionMessage,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';

// A filter or sort on a field answers questions about its value, so a role
// may only filter or sort on fields it can read. timelineActivity.properties
// holds the before/after values of every changed field, hidden ones
// included, so no permission-checked query may filter or sort on it.
export const validateFieldIsReadableInQueryOrThrow = ({
  queryBuilder,
  flatObjectMetadata,
  fieldMetadataId,
  fieldName,
}: {
  queryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  flatObjectMetadata: FlatObjectMetadata;
  fieldMetadataId: string | undefined;
  fieldName: string;
}): void => {
  if (queryBuilder.shouldBypassPermissionChecks) {
    return;
  }

  const isTimelineActivityProperties =
    flatObjectMetadata.universalIdentifier ===
      STANDARD_OBJECTS.timelineActivity.universalIdentifier &&
    fieldName === 'properties';

  const isHiddenFromRole =
    isDefined(fieldMetadataId) &&
    queryBuilder.objectRecordsPermissions?.[flatObjectMetadata.id]
      ?.restrictedFields?.[fieldMetadataId]?.canRead === false;

  if (isTimelineActivityProperties || isHiddenFromRole) {
    throw new PermissionsException(
      PermissionsExceptionMessage.PERMISSION_DENIED,
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  }
};
