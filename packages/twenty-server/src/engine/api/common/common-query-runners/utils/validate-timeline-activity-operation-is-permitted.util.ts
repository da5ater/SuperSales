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

const LINKED_RECORD_CACHED_NAME_FIELD_NAME = 'linkedRecordCachedName';

const PROTECTED_FIELD_NAMES = [
  PROPERTIES_FIELD_NAME,
  LINKED_RECORD_CACHED_NAME_FIELD_NAME,
  'name',
  'linkedObjectMetadataId',
];

// timelineActivity is a system object, so every role may write it. Its
// properties hold the before/after values of fields the role may not read:
// a read strips them, using the row's name (or linkedObjectMetadataId) to
// pick whose field permissions apply, but a write answers with the raw row.
// A role may still move history rows to another record (the alameen app's
// person merge re-points them through the API), so a write is refused only
// when it asks for properties back, sets properties or the columns that
// pick the permissions, or merges rows (which mixes those columns).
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

  // linkedRecordCachedName holds a linked note's or task's title.
  const selectsProperties =
    isDefined(selectedFields?.[PROPERTIES_FIELD_NAME]) ||
    isDefined(selectedFields?.[LINKED_RECORD_CACHED_NAME_FIELD_NAME]);
  const setsProtectedField = [data]
    .flat()
    .some(
      (record) =>
        isDefined(record) &&
        PROTECTED_FIELD_NAMES.some((fieldName) => fieldName in record),
    );
  const mergesRows = operationName === CommonQueryNames.MERGE_MANY;

  if (!selectsProperties && !setsProtectedField && !mergesRows) {
    return;
  }

  throw new PermissionsException(
    PermissionsExceptionMessage.PERMISSION_DENIED,
    PermissionsExceptionCode.PERMISSION_DENIED,
  );
};
