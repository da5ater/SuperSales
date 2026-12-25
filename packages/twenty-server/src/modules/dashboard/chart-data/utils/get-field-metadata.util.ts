import { isDefined } from 'twenty-shared/utils';

import { localizeApplicationMetadata } from 'src/engine/core-modules/i18n/utils/localize-application-metadata.util';
import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { type FlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/types/flat-entity-maps.type';
import { type FlatFieldMetadata } from 'src/engine/metadata-modules/flat-field-metadata/types/flat-field-metadata.type';
import {
  ChartDataException,
  ChartDataExceptionCode,
  generateChartDataExceptionMessage,
} from 'src/modules/dashboard/chart-data/exceptions/chart-data.exception';

export const getFieldMetadata = (
  fieldMetadataId: string,
  flatFieldMetadataMaps: FlatEntityMaps<FlatFieldMetadata>,
  locale?: string,
): FlatFieldMetadata => {
  const fieldMetadata = findFlatEntityByIdInFlatEntityMaps({
    flatEntityId: fieldMetadataId,
    flatEntityMaps: flatFieldMetadataMaps,
  });

  if (!isDefined(fieldMetadata)) {
    throw new ChartDataException(
      generateChartDataExceptionMessage(
        ChartDataExceptionCode.FIELD_METADATA_NOT_FOUND,
        fieldMetadataId,
      ),
      ChartDataExceptionCode.FIELD_METADATA_NOT_FOUND,
    );
  }

  if (locale !== 'en') {
    return fieldMetadata;
  }

  const translate = (value: string) =>
    localizeApplicationMetadata(
      fieldMetadata.universalIdentifier,
      value,
      locale,
    );

  return {
    ...fieldMetadata,
    label: translate(fieldMetadata.label),
    options:
      fieldMetadata.options?.map((option) => ({
        ...option,
        label: translate(option.label),
      })) ?? fieldMetadata.options,
  };
};
