import {
  type ObjectsPermissions,
  ViewFilterOperand,
} from 'twenty-shared/types';
import { Brackets, type ObjectLiteral } from 'typeorm';

import { type ObjectRecordFilter } from 'src/engine/api/graphql/workspace-query-builder/interfaces/object-record.interface';

import { CommonGroupByQueryRunnerService } from 'src/engine/api/common/common-query-runners/common-group-by-query-runner.service';
import { GraphqlQueryParser } from 'src/engine/api/graphql/graphql-query-runner/graphql-query-parsers/graphql-query.parser';
import { type GroupByWithRecordsService } from 'src/engine/api/graphql/graphql-query-runner/group-by/services/group-by-with-records.service';
import {
  PermissionsException,
  PermissionsExceptionCode,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import { type ViewFilterGroupService } from 'src/engine/metadata-modules/view-filter-group/services/view-filter-group.service';
import { type ViewFilterService } from 'src/engine/metadata-modules/view-filter/services/view-filter.service';
import { type ViewService } from 'src/engine/metadata-modules/view/services/view.service';
import {
  ADMIN_ROLE_PERMISSIONS,
  HIDDEN_FIELD_FIELDS,
  HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
  HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
  HIDDEN_FIELD_OBJECTS,
  RESTRICTED_ROLE_PERMISSIONS,
} from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';

// A group by with a viewId applies the view's saved filters and search text
// on the server. Those are the view's, not the caller's: fields the role
// can't read are left out of them, while a filter the caller writes on a
// hidden field is still refused.

type FakeQueryBuilder = WorkspaceSelectQueryBuilder<ObjectLiteral> & {
  sqlConditions: string[];
};

const createFakeQueryBuilder = (
  objectRecordsPermissions: ObjectsPermissions,
): FakeQueryBuilder => {
  const sqlConditions: string[] = [];

  const fakeQueryBuilder = {
    sqlConditions,
    objectRecordsPermissions,
    shouldBypassPermissionChecks: false,
    internalContext: {
      flatObjectMetadataMaps: HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
      flatFieldMetadataMaps: HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
    },
    expressionMap: { joinAttributes: [] },
    leftJoin: jest.fn(),
    withDeleted: jest.fn(),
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

const VIEW_ID = '44444444-0000-4000-8000-000000000001';

const bottomPriceViewFilter = {
  id: '44444444-0000-4000-8000-000000000002',
  fieldMetadataId: HIDDEN_FIELD_FIELDS.listingBottomPrice.id,
  operand: ViewFilterOperand.GREATER_THAN_OR_EQUAL,
  value: '1000',
  viewFilterGroupId: null,
  positionInViewFilterGroup: null,
  subFieldName: 'amountMicros',
  relationTargetFieldMetadataId: null,
};

const ownerSalaryViewFilter = {
  ...bottomPriceViewFilter,
  id: '44444444-0000-4000-8000-000000000003',
  fieldMetadataId: HIDDEN_FIELD_FIELDS.listingOwner.id,
  value: '100',
  subFieldName: null,
  relationTargetFieldMetadataId: HIDDEN_FIELD_FIELDS.memberSalary.id,
};

const nameViewFilter = {
  ...bottomPriceViewFilter,
  id: '44444444-0000-4000-8000-000000000004',
  fieldMetadataId: HIDDEN_FIELD_FIELDS.listingName.id,
  operand: ViewFilterOperand.CONTAINS,
  value: 'villa',
  subFieldName: null,
};

const applyGroupByFilters = async ({
  objectRecordsPermissions,
  viewFilters = [],
  anyFieldFilterValue = null,
  filter = {},
}: {
  objectRecordsPermissions: ObjectsPermissions;
  viewFilters?: object[];
  anyFieldFilterValue?: string | null;
  filter?: Partial<ObjectRecordFilter>;
}) => {
  const view = { id: VIEW_ID, anyFieldFilterValue };

  const service = new CommonGroupByQueryRunnerService(
    {
      findByViewId: jest
        .fn()
        .mockResolvedValue(
          viewFilters.map((viewFilter) => ({ ...viewFilter, view })),
        ),
    } as unknown as ViewFilterService,
    {
      findByViewId: jest.fn().mockResolvedValue([]),
    } as unknown as ViewFilterGroupService,
    {
      findById: jest.fn().mockResolvedValue(view),
    } as unknown as ViewService,
    {} as GroupByWithRecordsService,
  );

  const queryBuilder = createFakeQueryBuilder(objectRecordsPermissions);

  await service['addFiltersToQueryBuilder']({
    args: { viewId: VIEW_ID } as never,
    appliedFilters: filter as ObjectRecordFilter,
    queryBuilder,
    flatObjectMetadata: HIDDEN_FIELD_OBJECTS.listing,
    flatFieldMetadataMaps: HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
    workspaceId: 'workspace-id',
    commonQueryParser: new GraphqlQueryParser(
      HIDDEN_FIELD_OBJECTS.listing,
      HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
      HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
    ),
  });

  return queryBuilder.sqlConditions.join('\n');
};

describe('group by filters built from a view', () => {
  it('should search only the fields the role can read', async () => {
    const sql = await applyGroupByFilters({
      objectRecordsPermissions: RESTRICTED_ROLE_PERMISSIONS,
      anyFieldFilterValue: '1000',
    });

    expect(sql).toContain('"listing"."name"');
    expect(sql).not.toContain('bottomPrice');
  });

  it('should search every field for a role with no hidden fields', async () => {
    const sql = await applyGroupByFilters({
      objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
      anyFieldFilterValue: '1000',
    });

    expect(sql).toContain('"listing"."name"');
    expect(sql).toContain('"listing"."bottomPriceAmountMicros"');
  });

  it('should leave out saved view filters on fields the role cannot read', async () => {
    const sql = await applyGroupByFilters({
      objectRecordsPermissions: RESTRICTED_ROLE_PERMISSIONS,
      viewFilters: [
        bottomPriceViewFilter,
        ownerSalaryViewFilter,
        nameViewFilter,
      ],
    });

    expect(sql).toContain('"listing"."name"');
    expect(sql).not.toContain('bottomPrice');
    expect(sql).not.toContain('salary');
  });

  it('should keep every saved view filter for a role with no hidden fields', async () => {
    const sql = await applyGroupByFilters({
      objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
      viewFilters: [bottomPriceViewFilter, nameViewFilter],
    });

    expect(sql).toContain('"listing"."name"');
    expect(sql).toContain('"listing"."bottomPriceAmountMicros"');
  });

  it('should still refuse a filter the caller writes on a hidden field', async () => {
    let thrownError: unknown;

    try {
      await applyGroupByFilters({
        objectRecordsPermissions: RESTRICTED_ROLE_PERMISSIONS,
        anyFieldFilterValue: 'villa',
        filter: { bottomPrice: { amountMicros: { gte: 1 } } },
      });
    } catch (error) {
      thrownError = error;
    }

    expect(thrownError).toBeInstanceOf(PermissionsException);
    expect((thrownError as PermissionsException).code).toBe(
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  });
});
