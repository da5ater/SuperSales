import {
  AggregateOperations,
  FieldMetadataType,
  type ObjectsPermissions,
} from 'twenty-shared/types';

import { ProcessAggregateHelper } from 'src/engine/api/graphql/graphql-query-runner/helpers/process-aggregate.helper';
import { type AggregationField } from 'src/engine/api/graphql/workspace-schema-builder/utils/get-available-aggregations-from-object-fields.util';
import {
  PermissionsException,
  PermissionsExceptionCode,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import {
  ADMIN_ROLE_PERMISSIONS,
  buildRowLevelPermissionContext,
  RESTRICTED_ROLE_PERMISSIONS,
} from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';

// An aggregate answers questions about a field's values (how many distinct,
// how many empty), so it follows the same rule as a filter: a role may only
// aggregate fields it can read, and never timelineActivity.properties,
// whose diffs hold the values of other objects' hidden fields. Find-many,
// group-by and nested relation aggregates all go through this helper.

const aggregationField = ({
  fromField,
  aggregateOperation,
  fromFieldType = FieldMetadataType.TEXT,
  fromSubFields,
}: {
  fromField: string;
  aggregateOperation: AggregateOperations;
  fromFieldType?: FieldMetadataType;
  fromSubFields?: string[];
}): AggregationField =>
  ({
    fromField,
    fromFieldType,
    fromSubFields,
    aggregateOperation,
  }) as unknown as AggregationField;

const addAggregates = ({
  objectMetadataNameSingular,
  selectedAggregatedFields,
  objectRecordsPermissions = RESTRICTED_ROLE_PERMISSIONS,
  shouldBypassPermissionChecks = false,
}: {
  objectMetadataNameSingular: string;
  selectedAggregatedFields: Record<string, AggregationField>;
  objectRecordsPermissions?: ObjectsPermissions;
  shouldBypassPermissionChecks?: boolean;
}) => {
  const queryBuilder = {
    ...buildRowLevelPermissionContext(),
    objectRecordsPermissions,
    shouldBypassPermissionChecks,
    select: jest.fn(),
    addSelect: jest.fn(),
  };

  ProcessAggregateHelper.addSelectedAggregatedFieldsQueriesToQueryBuilder({
    selectedAggregatedFields,
    queryBuilder: queryBuilder as unknown as WorkspaceSelectQueryBuilder<never>,
    objectMetadataNameSingular,
  });

  return queryBuilder.addSelect.mock.calls.map(([, alias]) => alias);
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

const PROPERTIES_AGGREGATES: [string, AggregateOperations][] = [
  ['countUniqueValuesProperties', AggregateOperations.COUNT_UNIQUE_VALUES],
  ['countEmptyProperties', AggregateOperations.COUNT_EMPTY],
  ['countNotEmptyProperties', AggregateOperations.COUNT_NOT_EMPTY],
  ['percentageEmptyProperties', AggregateOperations.PERCENTAGE_EMPTY],
];

describe('aggregates on timeline activity properties', () => {
  it.each(PROPERTIES_AGGREGATES)(
    'should refuse %s for a restricted role',
    (aggregateName, aggregateOperation) => {
      expectPermissionDenied(() =>
        addAggregates({
          objectMetadataNameSingular: 'timelineActivity',
          selectedAggregatedFields: {
            [aggregateName]: aggregationField({
              fromField: 'properties',
              fromFieldType: FieldMetadataType.RAW_JSON,
              aggregateOperation,
            }),
          },
        }),
      );
    },
  );

  it.each(PROPERTIES_AGGREGATES)(
    'should refuse %s for a role with no hidden fields',
    (aggregateName, aggregateOperation) => {
      expectPermissionDenied(() =>
        addAggregates({
          objectMetadataNameSingular: 'timelineActivity',
          objectRecordsPermissions: ADMIN_ROLE_PERMISSIONS,
          selectedAggregatedFields: {
            [aggregateName]: aggregationField({
              fromField: 'properties',
              fromFieldType: FieldMetadataType.RAW_JSON,
              aggregateOperation,
            }),
          },
        }),
      );
    },
  );

  it('should refuse properties even next to an allowed aggregate', () => {
    expectPermissionDenied(() =>
      addAggregates({
        objectMetadataNameSingular: 'timelineActivity',
        selectedAggregatedFields: {
          totalCount: aggregationField({
            fromField: 'id',
            aggregateOperation: AggregateOperations.COUNT,
          }),
          countEmptyProperties: aggregationField({
            fromField: 'properties',
            aggregateOperation: AggregateOperations.COUNT_EMPTY,
          }),
        },
      }),
    );
  });

  it('should keep aggregates on properties when permission checks are bypassed', () => {
    const selectedAliases = addAggregates({
      objectMetadataNameSingular: 'timelineActivity',
      shouldBypassPermissionChecks: true,
      selectedAggregatedFields: Object.fromEntries(
        PROPERTIES_AGGREGATES.map(([aggregateName, aggregateOperation]) => [
          aggregateName,
          aggregationField({ fromField: 'properties', aggregateOperation }),
        ]),
      ),
    });

    expect(selectedAliases).toEqual(
      PROPERTIES_AGGREGATES.map(([aggregateName]) => aggregateName),
    );
  });

  it('should keep aggregates on other timeline activity fields', () => {
    const selectedAliases = addAggregates({
      objectMetadataNameSingular: 'timelineActivity',
      selectedAggregatedFields: {
        totalCount: aggregationField({
          fromField: 'id',
          aggregateOperation: AggregateOperations.COUNT,
        }),
        countUniqueValuesName: aggregationField({
          fromField: 'name',
          aggregateOperation: AggregateOperations.COUNT_UNIQUE_VALUES,
        }),
      },
    });

    expect(selectedAliases).toEqual(['totalCount', 'countUniqueValuesName']);
  });
});

describe('aggregates on fields the role cannot read', () => {
  it('should refuse an aggregate on a hidden field', () => {
    expectPermissionDenied(() =>
      addAggregates({
        objectMetadataNameSingular: 'listing',
        selectedAggregatedFields: {
          countEmptyBottomPrice: aggregationField({
            fromField: 'bottomPrice',
            fromFieldType: FieldMetadataType.CURRENCY,
            fromSubFields: ['amountMicros', 'currencyCode'],
            aggregateOperation: AggregateOperations.COUNT_EMPTY,
          }),
        },
      }),
    );
  });

  it('should refuse an aggregate on an object missing from the metadata', () => {
    expectPermissionDenied(() =>
      addAggregates({
        objectMetadataNameSingular: 'unknownObject',
        selectedAggregatedFields: {
          totalCount: aggregationField({
            fromField: 'id',
            aggregateOperation: AggregateOperations.COUNT,
          }),
        },
      }),
    );
  });

  it('should keep an aggregate on a readable field', () => {
    expect(
      addAggregates({
        objectMetadataNameSingular: 'listing',
        selectedAggregatedFields: {
          countNotEmptyName: aggregationField({
            fromField: 'name',
            aggregateOperation: AggregateOperations.COUNT_NOT_EMPTY,
          }),
        },
      }),
    ).toEqual(['countNotEmptyName']);
  });
});
