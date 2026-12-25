import { type I18n } from '@lingui/core';
import { isNonEmptyString } from '@sniptt/guards';
import { type APP_LOCALES, SOURCE_LOCALE } from 'twenty-shared/translations';
import { isDefined } from 'twenty-shared/utils';

import { generateMessageId } from 'src/engine/core-modules/i18n/utils/generateMessageId';
import { localizeApplicationMetadata } from 'src/engine/core-modules/i18n/utils/localize-application-metadata.util';
import { type FieldMetadataDTO } from 'src/engine/metadata-modules/field-metadata/dtos/field-metadata.dto';

export const resolveFieldMetadataStandardOverride = (
  fieldMetadata: Pick<
    FieldMetadataDTO,
    'label' | 'description' | 'icon' | 'isCustom' | 'standardOverrides'
  > & { universalIdentifier?: string },
  labelKey: 'label' | 'description' | 'icon',
  locale: keyof typeof APP_LOCALES | undefined,
  i18nInstance: I18n,
): string => {
  const safeLocale = locale ?? SOURCE_LOCALE;
  const value = fieldMetadata[labelKey] ?? '';
  const override = fieldMetadata.standardOverrides?.[labelKey];

  if (labelKey === 'icon') {
    return fieldMetadata.isCustom ? value : (override ?? value);
  }

  const translation =
    fieldMetadata.standardOverrides?.translations?.[safeLocale]?.[labelKey];

  if (isDefined(translation)) {
    return translation;
  }

  const source = fieldMetadata.isCustom ? value : override;

  if (isNonEmptyString(source)) {
    return localizeApplicationMetadata(
      fieldMetadata.universalIdentifier,
      source,
      safeLocale,
    );
  }

  if (fieldMetadata.isCustom) {
    return value;
  }

  const messageId = generateMessageId(value);
  const translatedMessage = i18nInstance._(messageId);

  return translatedMessage === messageId ? value : translatedMessage;
};
