import { type ObjectsPermissions } from 'twenty-shared/types';
import { Brackets, NotBrackets, type ObjectLiteral } from 'typeorm';

import {
  type ObjectRecordFilter,
  type ObjectRecordOrderBy,
} from 'src/engine/api/graphql/workspace-query-builder/interfaces/object-record.interface';
import { type WorkspaceInternalContext } from 'src/engine/twenty-orm/interfaces/workspace-internal-context.interface';

import { GraphqlQueryFilterConditionParser } from 'src/engine/api/graphql/graphql-query-runner/graphql-query-parsers/graphql-query-filter/graphql-query-filter-condition.parser';
import { GraphqlQueryParser } from 'src/engine/api/graphql/graphql-query-runner/graphql-query-parsers/graphql-query.parser';
import { type WorkspaceAuthContext } from 'src/engine/core-modules/auth/types/workspace-auth-context.type';
import {
  PermissionsException,
  PermissionsExceptionCode,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import { type FlatRowLevelPermissionPredicate } from 'src/engine/metadata-modules/row-level-permission-predicate/types/flat-row-level-permission-predicate.type';
import {
  ADMIN_ROLE_PERMISSIONS,
  buildRowLevelPermissionContext,
  HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
  HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
  HIDDEN_FIELD_OBJECTS,
  RESTRICTED_ROLE_PERMISSIONS,
  ROW_LEVEL_PREDICATES,
} from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';
import { applyRowLevelPermissionPredicates } from 'src/engine/twenty-orm/utils/apply-row-level-permission-predicates.util';

// A relation filter (listing -> owner, listing -> vault) answers questions
// about the related rows, so it must follow the role's permissions on the
// target object: refused when the role cannot read the target at all, and
// limited to the target rows the role's row-level rules let it see.

type WhereClause = [type: 'and' | 'or', renderedCondition: string];

type FakeQueryBuilder = WorkspaceSelectQueryBuilder<ObjectLiteral> & {
  clauses: WhereClause[];
};

// Records where clauses as SQL-like text, with parameter values inlined and
// brackets nested the way TypeORM nests them. Like TypeORM, it runs a
// bracket's factory as soon as the bracket is added.
const createWhereRecorder = () => {
  const clauses: WhereClause[] = [];

  const record =
    (type: 'and' | 'or') =>
    (condition: Brackets | string, conditionParams?: ObjectLiteral) => {
      clauses.push([type, renderCondition(condition, conditionParams ?? {})]);

      return recorder;
    };

  const recorder = {
    clauses,
    where: record('and'),
    andWhere: record('and'),
    orWhere: record('or'),
  };

  return recorder;
};

const renderClauses = (clauses: WhereClause[]): string =>
  clauses
    .map(
      ([type, renderedCondition], index) =>
        `${index === 0 ? '' : ` ${type.toUpperCase()} `}${renderedCondition}`,
    )
    .join('');

const renderCondition = (
  condition: Brackets | string,
  params: ObjectLiteral,
): string => {
  if (typeof condition === 'string') {
    return condition.replace(/(?<!:):(\w+)/g, (_match, paramName: string) =>
      JSON.stringify(params[paramName]),
    );
  }

  const innerRecorder = createWhereRecorder();

  condition.whereFactory(innerRecorder as never);

  const inner = renderClauses(innerRecorder.clauses);

  return condition instanceof NotBrackets ? `NOT (${inner})` : `(${inner})`;
};

const createFakeQueryBuilder = ({
  objectRecordsPermissions,
  shouldBypassPermissionChecks = false,
  predicates = [],
}: {
  objectRecordsPermissions: ObjectsPermissions;
  shouldBypassPermissionChecks?: boolean;
  predicates?: FlatRowLevelPermissionPredicate[];
}) => {
  const recorder = createWhereRecorder();
  const { internalContext, authContext } =
    buildRowLevelPermissionContext(predicates);

  const queryBuilder = Object.assign(recorder, {
    objectRecordsPermissions,
    shouldBypassPermissionChecks,
    internalContext,
    authContext,
    featureFlagMap: {},
    expressionMap: { joinAttributes: [], wheres: [], queryType: 'select' },
    leftJoin: jest.fn(),
  }) as unknown as FakeQueryBuilder;

  return {
    queryBuilder,
    render: () => renderClauses(queryBuilder.clauses),
  };
};

const applyFilter = ({
  filter,
  objectRecordsPermissions = RESTRICTED_ROLE_PERMISSIONS,
  shouldBypassPermissionChecks = false,
  predicates = [],
}: {
  filter: Partial<ObjectRecordFilter>;
  objectRecordsPermissions?: ObjectsPermissions;
  shouldBypassPermissionChecks?: boolean;
  predicates?: FlatRowLevelPermissionPredicate[];
}) => {
  const { queryBuilder, render } = createFakeQueryBuilder({
    objectRecordsPermissions,
    shouldBypassPermissionChecks,
    predicates,
  });

  new GraphqlQueryFilterConditionParser(
    HIDDEN_FIELD_OBJECTS.listing,
    HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
    HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
  ).parse(queryBuilder, 'listing', filter);

  return { queryBuilder, sql: render() };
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

describe('relation filters into an object the role cannot read', () => {
  it.each<[string, Partial<ObjectRecordFilter>]>([
    ['at top level', { vault: { name: { eq: 'a' } } }],
    [
      'inside and',
      { and: [{ name: { eq: 'a' } }, { vault: { name: { eq: 'a' } } }] },
    ],
    [
      'inside or',
      { or: [{ name: { eq: 'a' } }, { vault: { name: { eq: 'a' } } }] },
    ],
    ['inside not', { not: { vault: { name: { eq: 'a' } } } }],
    ['with an empty sub-filter', { vault: {} }],
  ])('should refuse the filter %s before any join', (_label, filter) => {
    const { queryBuilder } = createFakeQueryBuilder({
      objectRecordsPermissions: RESTRICTED_ROLE_PERMISSIONS,
    });

    expectPermissionDenied(() =>
      new GraphqlQueryFilterConditionParser(
        HIDDEN_FIELD_OBJECTS.listing,
        HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
        HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
      ).parse(queryBuilder, 'listing', filter),
    );
    expect(queryBuilder.leftJoin).not.toHaveBeenCalled();
  });

  it('should refuse a relation filter into an object the role has no permissions entry for', () => {
    const { [HIDDEN_FIELD_OBJECTS.member.id]: _member, ...withoutMember } =
      RESTRICTED_ROLE_PERMISSIONS;

    expectPermissionDenied(() =>
      applyFilter({
        objectRecordsPermissions: withoutMember,
        filter: { owner: { name: { eq: 'a' } } },
      }),
    );
  });

  it('should keep the filter for a role that can read the target', () => {
    const { sql } = applyFilter({
      objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
      filter: { vault: { name: { eq: 'a' } } },
    });

    expect(sql).toBe('(("vault"."name" = "a"))');
  });

  it('should keep the filter when permission checks are bypassed', () => {
    const { sql } = applyFilter({
      shouldBypassPermissionChecks: true,
      filter: { vault: { name: { eq: 'a' } } },
    });

    expect(sql).toBe('(("vault"."name" = "a"))');
  });
});

describe('relation filters into an object with row-level rules for the role', () => {
  const predicates = [ROW_LEVEL_PREDICATES.memberSalaryAtMost5000];

  it('should only match target rows the row-level rules let the role see', () => {
    const { sql } = applyFilter({
      predicates,
      filter: { owner: { name: { eq: 'a' } } },
    });

    // The owner's rule sits inside the relation's brackets, on its alias,
    // even though the role cannot read salary itself.
    expect(sql).toMatch(
      /^\(\("owner"\."name" = "a" AND \(+"owner"\."salary" <= 5000\)+\)\)$/,
    );
  });

  it('should treat a hidden target row as non-matching under not', () => {
    const { sql } = applyFilter({
      predicates,
      filter: { not: { owner: { name: { eq: 'a' } } } },
    });

    expect(sql).toMatch(
      /^\(NOT \(\("owner"\."name" = "a" AND \(+"owner"\."salary" <= 5000\)+\)\)\)$/,
    );
  });

  it('should apply the rules to a not inside the relation sub-filter', () => {
    const { sql } = applyFilter({
      predicates,
      filter: { owner: { not: { name: { eq: 'a' } } } },
    });

    expect(sql).toMatch(
      /^\(\(NOT \("owner"\."name" = "a"\) AND \(+"owner"\."salary" <= 5000\)+\)\)$/,
    );
  });

  it('should apply the rules to an empty relation sub-filter', () => {
    const { sql } = applyFilter({
      predicates,
      filter: { owner: {} },
    });

    expect(sql).toMatch(/^\(\(\(+"owner"\."salary" <= 5000\)+\)\)$/);
  });

  it('should add nothing for a target without rules for the role', () => {
    const { sql } = applyFilter({
      predicates: [ROW_LEVEL_PREDICATES.listingNameContainsMine],
      filter: { owner: { name: { eq: 'a' } } },
    });

    expect(sql).toBe('(("owner"."name" = "a"))');
  });

  it('should add nothing when permission checks are bypassed', () => {
    const { sql } = applyFilter({
      predicates,
      shouldBypassPermissionChecks: true,
      filter: { owner: { name: { eq: 'a' } } },
    });

    expect(sql).toBe('(("owner"."name" = "a"))');
  });
});

describe('row-level rules on the queried object', () => {
  it('should still apply them to the main alias', () => {
    const { queryBuilder, render } = createFakeQueryBuilder({
      objectRecordsPermissions: RESTRICTED_ROLE_PERMISSIONS,
      predicates: [ROW_LEVEL_PREDICATES.listingNameContainsMine],
    });

    applyRowLevelPermissionPredicates({
      queryBuilder,
      objectMetadata: HIDDEN_FIELD_OBJECTS.listing,
      internalContext:
        queryBuilder.internalContext as unknown as WorkspaceInternalContext,
      authContext: queryBuilder.authContext as unknown as WorkspaceAuthContext,
      featureFlagMap: {} as never,
    });

    expect(render()).toMatch(
      /^\(+"listing"\."name"(::text)? ILIKE "%mine%"\)+$/,
    );
  });
});

// A sort on a relation orders the rows by the related rows' values, so it
// answers the same questions a relation filter does.
describe('sorts on a relation', () => {
  const validateOrderBy = ({
    orderBy,
    objectRecordsPermissions = RESTRICTED_ROLE_PERMISSIONS,
    shouldBypassPermissionChecks = false,
    predicates = [],
  }: {
    orderBy: ObjectRecordOrderBy;
    objectRecordsPermissions?: ObjectsPermissions;
    shouldBypassPermissionChecks?: boolean;
    predicates?: FlatRowLevelPermissionPredicate[];
  }) => {
    const { queryBuilder } = createFakeQueryBuilder({
      objectRecordsPermissions,
      shouldBypassPermissionChecks,
      predicates,
    });

    new GraphqlQueryParser(
      HIDDEN_FIELD_OBJECTS.listing,
      HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
      HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
    ).validateOrderByIsReadableOrThrow(queryBuilder, orderBy);
  };

  const predicates = [ROW_LEVEL_PREDICATES.memberSalaryAtMost5000];

  it('should refuse a sort through a relation into an object the role cannot read', () => {
    expectPermissionDenied(() =>
      validateOrderBy({
        orderBy: [{ vault: { name: 'AscNullsFirst' } }] as ObjectRecordOrderBy,
      }),
    );
  });

  it('should refuse a sort through a relation into an object with row-level rules for the role', () => {
    expectPermissionDenied(() =>
      validateOrderBy({
        predicates,
        orderBy: [{ owner: { name: 'AscNullsFirst' } }] as ObjectRecordOrderBy,
      }),
    );
  });

  it('should keep a sort through a relation the role reads in full', () => {
    expect(() =>
      validateOrderBy({
        orderBy: [{ owner: { name: 'AscNullsFirst' } }] as ObjectRecordOrderBy,
      }),
    ).not.toThrow();
  });

  it('should keep the sort when permission checks are bypassed', () => {
    expect(() =>
      validateOrderBy({
        shouldBypassPermissionChecks: true,
        predicates,
        orderBy: [{ vault: { name: 'AscNullsFirst' } }] as ObjectRecordOrderBy,
      }),
    ).not.toThrow();
  });

  it("should keep a sort on the queried object's own field when the target has rules", () => {
    expect(() =>
      validateOrderBy({
        predicates,
        orderBy: [{ name: 'AscNullsFirst' }] as ObjectRecordOrderBy,
      }),
    ).not.toThrow();
  });
});
