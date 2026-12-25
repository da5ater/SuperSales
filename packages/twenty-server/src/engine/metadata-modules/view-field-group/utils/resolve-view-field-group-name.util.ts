import { type I18n } from '@lingui/core';

import { isDefined } from 'twenty-shared/utils';

import { generateMessageId } from 'src/engine/core-modules/i18n/utils/generateMessageId';
import { localizeApplicationMetadata } from 'src/engine/core-modules/i18n/utils/localize-application-metadata.util';
import { type ViewFieldGroupOverrides } from 'src/engine/metadata-modules/view-field-group/entities/view-field-group.entity';

export const resolveViewFieldGroupName = ({
  universalIdentifier,
  name,
  applicationId,
  twentyStandardApplicationId,
  overrides,
  i18nInstance,
}: {
  universalIdentifier?: string;
  name: string;
  applicationId: string;
  twentyStandardApplicationId: string;
  overrides?: ViewFieldGroupOverrides | null;
  i18nInstance: I18n;
}): string => {
  if (isDefined(overrides?.name)) {
    return name;
  }

  if (applicationId !== twentyStandardApplicationId) {
    return localizeApplicationMetadata(
      universalIdentifier,
      name,
      i18nInstance.locale,
    );
  }

  const messageId = generateMessageId(name);
  const translatedMessage = i18nInstance._(messageId);

  if (translatedMessage === messageId) {
    return name;
  }

  return translatedMessage;
};
