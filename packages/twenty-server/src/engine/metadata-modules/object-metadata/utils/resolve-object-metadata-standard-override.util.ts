import { type I18n } from '@lingui/core';
import { isNonEmptyString } from '@sniptt/guards';
import { type APP_LOCALES, SOURCE_LOCALE } from 'twenty-shared/translations';
import { isDefined } from 'twenty-shared/utils';

import { generateMessageId } from 'src/engine/core-modules/i18n/utils/generateMessageId';
import { localizeApplicationMetadata } from 'src/engine/core-modules/i18n/utils/localize-application-metadata.util';
import { type ObjectMetadataDTO } from 'src/engine/metadata-modules/object-metadata/dtos/object-metadata.dto';

export const resolveObjectMetadataStandardOverride = (
  objectMetadata: Pick<
    ObjectMetadataDTO,
    | 'color'
    | 'labelPlural'
    | 'labelSingular'
    | 'description'
    | 'icon'
    | 'isCustom'
    | 'standardOverrides'
  > & { universalIdentifier?: string },
  labelKey: 'color' | 'labelPlural' | 'labelSingular' | 'description' | 'icon',
  locale: keyof typeof APP_LOCALES | undefined,
  i18nInstance: I18n,
): string => {
  const safeLocale = locale ?? SOURCE_LOCALE;
  const value = objectMetadata[labelKey] ?? '';
  const override = objectMetadata.standardOverrides?.[labelKey];

  if (labelKey === 'icon' || labelKey === 'color') {
    return objectMetadata.isCustom ? value : (override ?? value);
  }

  const translation =
    objectMetadata.standardOverrides?.translations?.[safeLocale]?.[labelKey];

  if (isDefined(translation)) {
    return translation;
  }

  const source = objectMetadata.isCustom ? value : override;

  if (isNonEmptyString(source)) {
    return localizeApplicationMetadata(
      objectMetadata.universalIdentifier,
      source,
      safeLocale,
    );
  }

  if (objectMetadata.isCustom) {
    return value;
  }

  const messageId = generateMessageId(value);
  const translatedMessage = i18nInstance._(messageId);

  return translatedMessage === messageId ? value : translatedMessage;
};
