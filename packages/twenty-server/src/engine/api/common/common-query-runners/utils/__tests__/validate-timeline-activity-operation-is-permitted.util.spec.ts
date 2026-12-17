import { CommonQueryNames } from 'src/engine/api/common/types/common-query-args.type';

import { validateTimelineActivityOperationIsPermittedOrThrow } from 'src/engine/api/common/common-query-runners/utils/validate-timeline-activity-operation-is-permitted.util';
import {
  PermissionsException,
  PermissionsExceptionCode,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import { HIDDEN_FIELD_OBJECTS } from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type RolePermissionConfig } from 'src/engine/twenty-orm/types/role-permission-config';

// Every role reads and writes timelineActivity, a system object. Its
// properties hold the before/after values of hidden fields: a read strips
// them, but a write answers with the raw row. So a role's write may move a
// history row (a merge re-points it to the kept record) but may neither ask
// for its properties back nor set them.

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

const validate =
  (
    overrides: Partial<
      Parameters<typeof validateTimelineActivityOperationIsPermittedOrThrow>[0]
    >,
  ) =>
  () =>
    validateTimelineActivityOperationIsPermittedOrThrow({
      flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
      operationName: CommonQueryNames.UPDATE_MANY,
      rolePermissionConfig: ROLE,
      selectedFields: { id: true, updatedAt: true },
      data: { targetPersonId: 'keeper-id' },
      ...overrides,
    });

const expectPermissionDenied = (run: () => void) => {
  let thrownError: unknown;

  try {
    run();
  } catch (error) {
    thrownError = error;
  }

  expect(thrownError).toBeInstanceOf(PermissionsException);
  expect((thrownError as PermissionsException).code).toBe(
    PermissionsExceptionCode.PERMISSION_DENIED,
  );
};

describe('validateTimelineActivityOperationIsPermittedOrThrow', () => {
  it.each(WRITE_OPERATIONS)(
    'should refuse %s on timeline activities for a role when it selects properties',
    (operationName) => {
      expectPermissionDenied(
        validate({
          operationName,
          selectedFields: { id: true, properties: true },
        }),
      );
    },
  );

  it.each(
    WRITE_OPERATIONS.filter(
      (operationName) => operationName !== CommonQueryNames.MERGE_MANY,
    ),
  )(
    'should keep %s on timeline activities for a role when it does not select properties',
    (operationName) => {
      expect(validate({ operationName, data: undefined })).not.toThrow();
    },
  );

  it('should keep a role moving history rows to another record', () => {
    expect(validate({})).not.toThrow();
  });

  it('should refuse a role setting properties on one row', () => {
    expectPermissionDenied(validate({ data: { properties: { diff: {} } } }));
  });

  it('should refuse a role wiping properties', () => {
    expectPermissionDenied(validate({ data: { properties: null } }));
  });

  it.each(['name', 'linkedObjectMetadataId'])(
    'should refuse a role setting %s, which decides whose fields the diff holds',
    (fieldName) => {
      expectPermissionDenied(
        validate({ data: { [fieldName]: 'note.updated' } }),
      );
    },
  );

  it('should refuse a write that asks for or sets a linked note title back', () => {
    expectPermissionDenied(
      validate({ selectedFields: { id: true, linkedRecordCachedName: true } }),
    );
    expectPermissionDenied(
      validate({ data: { linkedRecordCachedName: 'Renamed' } }),
    );
  });

  it('should refuse a role merging history rows', () => {
    expectPermissionDenied(
      validate({ operationName: CommonQueryNames.MERGE_MANY, data: undefined }),
    );
  });

  it('should refuse a role setting properties on any row of a batch', () => {
    expectPermissionDenied(
      validate({
        operationName: CommonQueryNames.CREATE_MANY,
        data: [{ name: 'listing.updated' }, { properties: { diff: {} } }],
      }),
    );
  });

  it.each(READ_OPERATIONS)(
    'should keep %s on timeline activities for a role, properties included',
    (operationName) => {
      expect(
        validate({
          operationName,
          selectedFields: { id: true, properties: true },
          data: undefined,
        }),
      ).not.toThrow();
    },
  );

  it('should keep writes on timeline activities when permission checks are bypassed', () => {
    expect(
      validate({
        rolePermissionConfig: { shouldBypassPermissionChecks: true },
        selectedFields: { id: true, properties: true },
        data: { properties: { diff: {} } },
      }),
    ).not.toThrow();
  });

  it('should keep writes on other objects', () => {
    expect(
      validate({
        flatObjectMetadata: HIDDEN_FIELD_OBJECTS.listing,
        selectedFields: { id: true, properties: true },
        data: { properties: {} },
      }),
    ).not.toThrow();
  });
});
