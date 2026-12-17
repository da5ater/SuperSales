import { isFieldReadableInQuery } from 'src/engine/api/graphql/graphql-query-runner/graphql-query-parsers/utils/validate-field-is-readable-in-query.util';
import {
  type ObjectsPermissions,
  OrderByDirection,
  type OrderByWithGroupBy,
} from 'twenty-shared/types';
import { Brackets, type ObjectLiteral } from 'typeorm';

import {
  type ObjectRecordFilter,
  type ObjectRecordOrderBy,
} from 'src/engine/api/graphql/workspace-query-builder/interfaces/object-record.interface';

import { GraphqlQueryFilterConditionParser } from 'src/engine/api/graphql/graphql-query-runner/graphql-query-parsers/graphql-query-filter/graphql-query-filter-condition.parser';
import { GraphqlQueryFilterFieldParser } from 'src/engine/api/graphql/graphql-query-runner/graphql-query-parsers/graphql-query-filter/graphql-query-filter-field.parser';
import { GraphqlQueryParser } from 'src/engine/api/graphql/graphql-query-runner/graphql-query-parsers/graphql-query.parser';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import {
  PermissionsException,
  PermissionsExceptionCode,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import {
  ADMIN_ROLE_PERMISSIONS,
  buildRowLevelPermissionContext,
  HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
  HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
  HIDDEN_FIELD_OBJECTS,
  RESTRICTED_ROLE_PERMISSIONS,
} from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';

type FakeQueryBuilder = WorkspaceSelectQueryBuilder<ObjectLiteral> & {
  sqlConditions: string[];
};

// Records the SQL the parsers would add, running bracket factories the way
// TypeORM does when a where clause is added.
const createFakeQueryBuilder = ({
  objectRecordsPermissions,
  shouldBypassPermissionChecks = false,
}: {
  objectRecordsPermissions: ObjectsPermissions;
  shouldBypassPermissionChecks?: boolean;
}): FakeQueryBuilder => {
  const sqlConditions: string[] = [];

  const fakeQueryBuilder = {
    sqlConditions,
    objectRecordsPermissions,
    shouldBypassPermissionChecks,
    ...buildRowLevelPermissionContext(),
    expressionMap: { joinAttributes: [] },
    leftJoin: jest.fn(),
    orderBy: jest.fn(),
  } as unknown as FakeQueryBuilder;

  const addCondition = (condition: Brackets | string) => {
    if (condition instanceof Brackets) {
      condition.whereFactory(fakeQueryBuilder);
    } else {
      sqlConditions.push(condition);
    }

    return fakeQueryBuilder;
  };

  Object.assign(fakeQueryBuilder, {
    where: addCondition,
    andWhere: addCondition,
    orWhere: addCondition,
  });

  return fakeQueryBuilder;
};

const applyFilter = ({
  flatObjectMetadata = HIDDEN_FIELD_OBJECTS.listing,
  filter,
  objectRecordsPermissions = RESTRICTED_ROLE_PERMISSIONS,
  shouldBypassPermissionChecks = false,
}: {
  flatObjectMetadata?: FlatObjectMetadata;
  filter: Partial<ObjectRecordFilter>;
  objectRecordsPermissions?: ObjectsPermissions;
  shouldBypassPermissionChecks?: boolean;
}) => {
  const queryBuilder = createFakeQueryBuilder({
    objectRecordsPermissions,
    shouldBypassPermissionChecks,
  });

  new GraphqlQueryFilterConditionParser(
    flatObjectMetadata,
    HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
    HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
  ).parse(queryBuilder, flatObjectMetadata.nameSingular, filter);

  return queryBuilder.sqlConditions;
};

const applyOrder = ({
  flatObjectMetadata = HIDDEN_FIELD_OBJECTS.listing,
  orderBy,
  objectRecordsPermissions = RESTRICTED_ROLE_PERMISSIONS,
  shouldBypassPermissionChecks = false,
}: {
  flatObjectMetadata?: FlatObjectMetadata;
  orderBy: ObjectRecordOrderBy;
  objectRecordsPermissions?: ObjectsPermissions;
  shouldBypassPermissionChecks?: boolean;
}) => {
  const queryBuilder = createFakeQueryBuilder({
    objectRecordsPermissions,
    shouldBypassPermissionChecks,
  });

  new GraphqlQueryParser(
    flatObjectMetadata,
    HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
    HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
  ).applyOrderToBuilder(queryBuilder, orderBy, flatObjectMetadata.nameSingular);

  return queryBuilder;
};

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

const expectConditionsOnColumns = (
  sqlConditions: string[],
  columns: string[],
) => {
  for (const column of columns) {
    expect(
      sqlConditions.some((sqlCondition) => sqlCondition.includes(column)),
    ).toBe(true);
  }
};

describe('filters on fields the role cannot read', () => {
  it.each<[string, Partial<ObjectRecordFilter>]>([
    [
      'a hidden composite field',
      { bottomPrice: { amountMicros: { gte: 1_000_000 } } },
    ],
    [
      'a hidden field inside and',
      {
        and: [
          { name: { eq: 'a' } },
          { bottomPrice: { amountMicros: { gte: 1 } } },
        ],
      },
    ],
    [
      'a hidden field inside or',
      {
        or: [
          { name: { eq: 'a' } },
          { bottomPrice: { amountMicros: { gte: 1 } } },
        ],
      },
    ],
    [
      'a hidden field inside not',
      { not: { bottomPrice: { amountMicros: { gte: 1 } } } },
    ],
    [
      'the join column of a hidden relation',
      { secretOwnerId: { eq: '11111111-0000-4000-8000-0000000000aa' } },
    ],
    ['a hidden relation by name', { secretOwner: { name: { eq: 'a' } } }],
    [
      'a hidden field on the relation target',
      { owner: { salary: { gte: 100 } } },
    ],
  ])('should refuse %s before any SQL is built', (_label, filter) => {
    expectPermissionDenied(() => applyFilter({ filter }));
  });

  it('should refuse whatever value the filter compares against', () => {
    expectPermissionDenied(() =>
      applyFilter({
        filter: { bottomPrice: { amountMicros: { is: 'NULL' } } },
      }),
    );
  });

  it('should refuse a like filter on timeline activity properties', () => {
    expectPermissionDenied(() =>
      applyFilter({
        flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
        objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
        filter: { properties: { like: '%bottomPrice%' } },
      }),
    );
  });

  it('should not let a role filter, sort or group on a linked note title in the history', () => {
    const inQuery = (shouldBypassPermissionChecks: boolean) =>
      isFieldReadableInQuery({
        queryBuilder: {
          shouldBypassPermissionChecks,
          objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
        } as unknown as WorkspaceSelectQueryBuilder<ObjectLiteral>,
        flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
        fieldMetadataId: undefined,
        fieldName: 'linkedRecordCachedName',
      });

    expect(inQuery(false)).toBe(false);
    expect(inQuery(true)).toBe(true);
  });

  it('should keep filters on readable fields of an object with hidden fields', () => {
    const sqlConditions = applyFilter({
      filter: {
        and: [{ name: { eq: 'a' } }, { owner: { name: { eq: 'b' } } }],
        ownerId: { eq: '11111111-0000-4000-8000-0000000000aa' },
      },
    });

    expectConditionsOnColumns(sqlConditions, [
      '"listing"."name"',
      '"owner"."name"',
      '"listing"."ownerId"',
    ]);
  });

  it('should keep filters on timeline activity fields other than properties', () => {
    const sqlConditions = applyFilter({
      flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
      filter: { name: { eq: 'listing.updated' } },
    });

    expectConditionsOnColumns(sqlConditions, ['"timelineActivity"."name"']);
  });

  it('should keep every filter for a role with no hidden fields', () => {
    const sqlConditions = applyFilter({
      objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
      filter: {
        bottomPrice: { amountMicros: { gte: 1 } },
        owner: { salary: { gte: 100 } },
      },
    });

    expectConditionsOnColumns(sqlConditions, [
      '"listing"."bottomPriceAmountMicros"',
      '"owner"."salary"',
    ]);
  });

  it('should keep every filter when permission checks are bypassed', () => {
    const sqlConditions = applyFilter({
      shouldBypassPermissionChecks: true,
      filter: {
        bottomPrice: { amountMicros: { gte: 1 } },
        secretOwnerId: { eq: '11111111-0000-4000-8000-0000000000aa' },
      },
    });

    expectConditionsOnColumns(sqlConditions, [
      '"listing"."bottomPriceAmountMicros"',
      '"listing"."secretOwnerId"',
    ]);
  });

  it('should keep every timeline activity filter when permission checks are bypassed', () => {
    const sqlConditions = applyFilter({
      flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
      shouldBypassPermissionChecks: true,
      filter: { properties: { like: '%bottomPrice%' } },
    });

    expectConditionsOnColumns(sqlConditions, [
      '"timelineActivity"."properties"',
    ]);
  });

  it('should still apply a row-level permission predicate on a hidden field', () => {
    const queryBuilder = createFakeQueryBuilder({
      objectRecordsPermissions: RESTRICTED_ROLE_PERMISSIONS,
    });

    // Row-level permission predicates go through the field parser directly.
    new GraphqlQueryFilterFieldParser(
      HIDDEN_FIELD_OBJECTS.listing,
      HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
    ).parse(
      queryBuilder,
      queryBuilder,
      'listing',
      'secretOwnerId',
      { eq: '11111111-0000-4000-8000-0000000000aa' },
      true,
    );

    expectConditionsOnColumns(queryBuilder.sqlConditions, [
      '"listing"."secretOwnerId"',
    ]);
  });
});

describe('sorts on fields the role cannot read', () => {
  it('should refuse a sort on a hidden field', () => {
    expectPermissionDenied(() =>
      applyOrder({
        orderBy: [
          { bottomPrice: { amountMicros: OrderByDirection.AscNullsFirst } },
        ],
      }),
    );
  });

  it('should refuse a sort on timeline activity properties', () => {
    expectPermissionDenied(() =>
      applyOrder({
        flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
        objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
        orderBy: [{ properties: OrderByDirection.AscNullsFirst }],
      }),
    );
  });

  it('should keep a sort on a readable field', () => {
    const queryBuilder = applyOrder({
      orderBy: [{ name: OrderByDirection.AscNullsFirst }],
    });

    expect(queryBuilder.orderBy).toHaveBeenCalledTimes(1);
  });

  it('should keep a sort on timeline activity properties when permission checks are bypassed', () => {
    const queryBuilder = applyOrder({
      flatObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
      shouldBypassPermissionChecks: true,
      orderBy: [{ properties: OrderByDirection.AscNullsFirst }],
    });

    expect(queryBuilder.orderBy).toHaveBeenCalledTimes(1);
  });
});

describe('group by sorts on aggregates of fields the role cannot read', () => {
  const applyGroupByOrder = ({
    orderBy,
    objectRecordsPermissions = RESTRICTED_ROLE_PERMISSIONS,
    shouldBypassPermissionChecks = false,
  }: {
    orderBy: OrderByWithGroupBy;
    objectRecordsPermissions?: ObjectsPermissions;
    shouldBypassPermissionChecks?: boolean;
  }) => {
    const queryBuilder = createFakeQueryBuilder({
      objectRecordsPermissions,
      shouldBypassPermissionChecks,
    });

    new GraphqlQueryParser(
      HIDDEN_FIELD_OBJECTS.listing,
      HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
      HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
    ).applyGroupByOrderToBuilder(queryBuilder, orderBy, []);

    return queryBuilder;
  };

  it.each([
    'maxBottomPriceAmountMicros',
    'countEmptyBottomPrice',
    'sumBottomPriceAmountMicros',
  ])('should refuse a sort on %s', (aggregateName) => {
    expectPermissionDenied(() =>
      applyGroupByOrder({
        orderBy: [
          { aggregate: { [aggregateName]: OrderByDirection.AscNullsFirst } },
        ],
      }),
    );
  });

  it('should keep a sort on an aggregate of a readable field', () => {
    const queryBuilder = applyGroupByOrder({
      orderBy: [
        { aggregate: { countNotEmptyName: OrderByDirection.AscNullsFirst } },
      ],
    });

    expect(queryBuilder.orderBy).toHaveBeenCalledTimes(1);
  });

  it('should keep a sort on a hidden aggregate for a role with no hidden fields', () => {
    const queryBuilder = applyGroupByOrder({
      objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
      orderBy: [
        {
          aggregate: {
            maxBottomPriceAmountMicros: OrderByDirection.AscNullsFirst,
          },
        },
      ],
    });

    expect(queryBuilder.orderBy).toHaveBeenCalledTimes(1);
  });

  it('should keep a sort on a hidden aggregate when permission checks are bypassed', () => {
    const queryBuilder = applyGroupByOrder({
      shouldBypassPermissionChecks: true,
      orderBy: [
        {
          aggregate: {
            maxBottomPriceAmountMicros: OrderByDirection.AscNullsFirst,
          },
        },
      ],
    });

    expect(queryBuilder.orderBy).toHaveBeenCalledTimes(1);
  });
});
