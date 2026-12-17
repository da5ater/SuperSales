import { isDefined } from 'twenty-shared/utils';
import { type ObjectLiteral } from 'typeorm';

import { validateFieldIsReadableInQueryOrThrow } from 'src/engine/api/graphql/graphql-query-runner/graphql-query-parsers/utils/validate-field-is-readable-in-query.util';
import { type AggregationField } from 'src/engine/api/graphql/workspace-schema-builder/utils/get-available-aggregations-from-object-fields.util';
import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { buildFieldMapsFromFlatObjectMetadata } from 'src/engine/metadata-modules/flat-field-metadata/utils/build-field-maps-from-flat-object-metadata.util';
import {
  PermissionsException,
  PermissionsExceptionCode,
  PermissionsExceptionMessage,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';

// An aggregate (count distinct, count empty...) answers questions about a
// field's values like a filter does, so it follows the filter rule. The
// select permission check skips system objects, timelineActivity included,
// so this check runs on the aggregated field itself.
export const validateAggregatedFieldIsReadableInQueryOrThrow = ({
  queryBuilder,
  objectMetadataNameSingular,
  aggregatedField,
}: {
  queryBuilder: WorkspaceSelectQueryBuilder<ObjectLiteral>;
  objectMetadataNameSingular: string;
  aggregatedField: AggregationField;
}): void => {
  if (
    queryBuilder.shouldBypassPermissionChecks ||
    !isDefined(aggregatedField?.fromField)
  ) {
    return;
  }

  const {
    objectIdByNameSingular,
    flatObjectMetadataMaps,
    flatFieldMetadataMaps,
  } = queryBuilder.internalContext;

  const objectMetadataId = objectIdByNameSingular[objectMetadataNameSingular];

  const flatObjectMetadata = isDefined(objectMetadataId)
    ? findFlatEntityByIdInFlatEntityMaps({
        flatEntityId: objectMetadataId,
        flatEntityMaps: flatObjectMetadataMaps,
      })
    : undefined;

  if (!isDefined(flatObjectMetadata)) {
    throw new PermissionsException(
      PermissionsExceptionMessage.PERMISSION_DENIED,
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  }

  const { fieldIdByName } = buildFieldMapsFromFlatObjectMetadata(
    flatFieldMetadataMaps,
    flatObjectMetadata,
  );

  validateFieldIsReadableInQueryOrThrow({
    queryBuilder,
    flatObjectMetadata,
    fieldMetadataId: fieldIdByName[aggregatedField.fromField],
    fieldName: aggregatedField.fromField,
  });
};
