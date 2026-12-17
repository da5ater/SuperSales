import { CommonQueryNames } from 'src/engine/api/common/types/common-query-args.type';

import { validateTimelineActivityOperationIsPermittedOrThrow } from 'src/engine/api/common/common-query-runners/utils/validate-timeline-activity-operation-is-permitted.util';
import {
  PermissionsException,
  PermissionsExceptionCode,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import { HIDDEN_FIELD_OBJECTS } from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type RolePermissionConfig } from 'src/engine/twenty-orm/types/role-permission-config';

// Every role reads and writes timelineActivity, a system object, and a
// write returns the rows it touched with their properties.diff, which
// holds the values of hidden fields. Users never write record history (the
// timeline job does, bypassing permission checks), so only reads are let
// through for a role.

const ROLE: RolePermissionConfig = { intersectionOf: ['role-id'] };

const READ_OPERATIONS = [
  CommonQueryNames.FIND_ONE,
  CommonQueryNames.FIND_MANY,
  CommonQueryNames.GROUP_BY,
  CommonQueryNames.FIND_DUPLICATES,
];

const WRITE_OPERATIONS = Object.values(CommonQueryNames).filter(
  (operationName) => !READ_OPERATIONS.includes(operationName),
);

describe('validateTimelineActivityOperationIsPermittedOrThrow', () => {
  it.each(WRITE_OPERATIONS)(
    'should refuse %s on timeline activities for a role',
    (operationName) => {
      let thrownError: unknown;

      try {
        validateTimelineActivityOperationIsPermittedOrThrow({
          flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
          operationName,
          rolePermissionConfig: ROLE,
        });
      } catch (error) {
        thrownError = error;
      }

      expect(thrownError).toBeInstanceOf(PermissionsException);
      expect((thrownError as PermissionsException).code).toBe(
        PermissionsExceptionCode.PERMISSION_DENIED,
      );
    },
  );

  it.each(READ_OPERATIONS)(
    'should keep %s on timeline activities for a role',
    (operationName) => {
      expect(() =>
        validateTimelineActivityOperationIsPermittedOrThrow({
          flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
          operationName,
          rolePermissionConfig: ROLE,
        }),
      ).not.toThrow();
    },
  );

  it('should keep writes on timeline activities when permission checks are bypassed', () => {
    expect(() =>
      validateTimelineActivityOperationIsPermittedOrThrow({
        flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
        operationName: CommonQueryNames.UPDATE_ONE,
        rolePermissionConfig: { shouldBypassPermissionChecks: true },
      }),
    ).not.toThrow();
  });

  it('should keep writes on other objects', () => {
    expect(() =>
      validateTimelineActivityOperationIsPermittedOrThrow({
        flatObjectMetadata: HIDDEN_FIELD_OBJECTS.listing,
        operationName: CommonQueryNames.UPDATE_ONE,
        rolePermissionConfig: ROLE,
      }),
    ).not.toThrow();
  });
});
