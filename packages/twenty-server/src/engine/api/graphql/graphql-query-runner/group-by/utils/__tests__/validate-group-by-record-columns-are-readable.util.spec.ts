import { type ObjectsPermissions } from 'twenty-shared/types';
import { type ObjectLiteral } from 'typeorm';

import { validateGroupByRecordColumnsAreReadableOrThrow } from 'src/engine/api/graphql/graphql-query-runner/group-by/utils/validate-group-by-record-columns-are-readable.util';
import {
  PermissionsException,
  PermissionsExceptionCode,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import {
  ADMIN_ROLE_PERMISSIONS,
  HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
  HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
  HIDDEN_FIELD_OBJECT_ID_BY_NAME_SINGULAR,
  HIDDEN_FIELD_OBJECTS,
  RESTRICTED_ROLE_PERMISSIONS,
} from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';

// Group by with records reads its records from a subquery, which the
// query builder's own select check skips, so the record columns are
// checked against the role before the query runs.

const validate = ({
  columnNames,
  objectRecordsPermissions = RESTRICTED_ROLE_PERMISSIONS,
  shouldBypassPermissionChecks = false,
}: {
  columnNames: string[];
  objectRecordsPermissions?: ObjectsPermissions;
  shouldBypassPermissionChecks?: boolean;
}) =>
  validateGroupByRecordColumnsAreReadableOrThrow({
    queryBuilder: {
      objectRecordsPermissions,
      shouldBypassPermissionChecks,
      internalContext: {
        flatObjectMetadataMaps: HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
        flatFieldMetadataMaps: HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
        objectIdByNameSingular: HIDDEN_FIELD_OBJECT_ID_BY_NAME_SINGULAR,
      },
    } as unknown as WorkspaceSelectQueryBuilder<ObjectLiteral>,
    flatObjectMetadata: HIDDEN_FIELD_OBJECTS.listing,
    columnNames,
  });

const expectPermissionDenied = (run: () => unknown) => {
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

describe('validateGroupByRecordColumnsAreReadableOrThrow', () => {
  it.each([
    ['a hidden composite field', ['name', 'bottomPriceAmountMicros']],
    ['the join column of a hidden relation', ['name', 'secretOwnerId']],
  ])('should refuse records that select %s', (_label, columnNames) => {
    expectPermissionDenied(() => validate({ columnNames }));
  });

  it('should keep records that select only readable fields', () => {
    expect(() => validate({ columnNames: ['name', 'ownerId'] })).not.toThrow();
  });

  it('should keep hidden columns for a role with no hidden fields', () => {
    expect(() =>
      validate({
        columnNames: ['bottomPriceAmountMicros', 'secretOwnerId'],
        objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
      }),
    ).not.toThrow();
  });

  it('should keep hidden columns when permission checks are bypassed', () => {
    expect(() =>
      validate({
        columnNames: ['bottomPriceAmountMicros', 'secretOwnerId'],
        shouldBypassPermissionChecks: true,
      }),
    ).not.toThrow();
  });
});
