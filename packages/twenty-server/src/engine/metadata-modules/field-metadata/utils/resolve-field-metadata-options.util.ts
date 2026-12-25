import { type APP_LOCALES } from 'twenty-shared/translations';

import { localizeApplicationMetadata } from 'src/engine/core-modules/i18n/utils/localize-application-metadata.util';
import { type FieldMetadataDTO } from 'src/engine/metadata-modules/field-metadata/dtos/field-metadata.dto';

export const resolveFieldMetadataOptions = (
  {
    universalIdentifier,
    options,
  }: Pick<FieldMetadataDTO, 'universalIdentifier' | 'options'>,
  locale: keyof typeof APP_LOCALES,
): FieldMetadataDTO['options'] => {
  if (!options || locale !== 'en') {
    return options;
  }

  return options.map((option) => {
    const label = localizeApplicationMetadata(
      universalIdentifier,
      option.label,
      locale,
    );

    return label === option.label ? option : { ...option, label };
  });
};
