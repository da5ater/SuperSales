import { STANDARD_OBJECTS } from 'twenty-shared/metadata';
import { type ObjectRecord } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';

import { CommonQueryNames } from 'src/engine/api/common/types/common-query-args.type';
import { type CommonSelectedFields } from 'src/engine/api/common/types/common-selected-fields-result.type';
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

const PROPERTIES_FIELD_NAME = 'properties';

// timelineActivity is a system object, so every role may write it. Its
// properties hold the before/after values of fields the role may not read:
// a read strips them, but a write answers with the raw row. A role may still
// move history rows (an app merging people re-points them to the kept
// record), so only a write that asks for properties back, or sets them, is
// refused.
export const validateTimelineActivityOperationIsPermittedOrThrow = ({
  flatObjectMetadata,
  operationName,
  rolePermissionConfig,
  selectedFields,
  data,
}: {
  flatObjectMetadata: FlatObjectMetadata;
  operationName: CommonQueryNames;
  rolePermissionConfig: RolePermissionConfig;
  selectedFields: CommonSelectedFields | undefined;
  data: Partial<ObjectRecord> | Partial<ObjectRecord>[] | undefined;
}): void => {
  if (
    'shouldBypassPermissionChecks' in rolePermissionConfig ||
    flatObjectMetadata.universalIdentifier !==
      STANDARD_OBJECTS.timelineActivity.universalIdentifier ||
    TIMELINE_ACTIVITY_READ_OPERATIONS.has(operationName)
  ) {
    return;
  }

  const selectsProperties = isDefined(selectedFields?.[PROPERTIES_FIELD_NAME]);
  const setsProperties = [data]
    .flat()
    .some((record) => isDefined(record) && PROPERTIES_FIELD_NAME in record);

  if (!selectsProperties && !setsProperties) {
    return;
  }

  throw new PermissionsException(
    PermissionsExceptionMessage.PERMISSION_DENIED,
    PermissionsExceptionCode.PERMISSION_DENIED,
  );
};
