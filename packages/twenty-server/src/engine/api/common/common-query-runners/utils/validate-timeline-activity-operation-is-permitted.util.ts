import { STANDARD_OBJECTS } from 'twenty-shared/metadata';

import { CommonQueryNames } from 'src/engine/api/common/types/common-query-args.type';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import {
  PermissionsException,
  PermissionsExceptionCode,
  PermissionsExceptionMessage,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import { type RolePermissionConfig } from 'src/engine/twenty-orm/types/role-permission-config';

const TIMELINE_ACTIVITY_READ_OPERATIONS = new Set<CommonQueryNames>([
  CommonQueryNames.FIND_ONE,
  CommonQueryNames.FIND_MANY,
  CommonQueryNames.GROUP_BY,
  CommonQueryNames.FIND_DUPLICATES,
]);

// timelineActivity is a system object, so every role may write it, and a
// write returns the rows it touched with their raw properties.diff, which
// holds the values of fields the role may not read. Users never write
// record history (the timeline job does, bypassing permission checks), so
// the API only lets a role read it, where the diff is stripped.
// Server code that rewrites history rows with a role (merge moving them to
// the kept record) uses the repository directly and is not affected.
export const validateTimelineActivityOperationIsPermittedOrThrow = ({
  flatObjectMetadata,
  operationName,
  rolePermissionConfig,
}: {
  flatObjectMetadata: FlatObjectMetadata;
  operationName: CommonQueryNames;
  rolePermissionConfig: RolePermissionConfig;
}): void => {
  if (
    'shouldBypassPermissionChecks' in rolePermissionConfig ||
    flatObjectMetadata.universalIdentifier !==
      STANDARD_OBJECTS.timelineActivity.universalIdentifier ||
    TIMELINE_ACTIVITY_READ_OPERATIONS.has(operationName)
  ) {
    return;
  }

  throw new PermissionsException(
    PermissionsExceptionMessage.PERMISSION_DENIED,
    PermissionsExceptionCode.PERMISSION_DENIED,
  );
};
