import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import { type CommandMenuContextApi, type Nullable } from 'twenty-shared/types';
import { interpolateCommandMenuItemTemplate } from 'twenty-shared/utils';
import {
  type CommandMenuItemFieldsFragment,
  EngineComponentKey,
} from '~/generated-metadata/graphql';

type InterpolatedCommandMenuItemFields = {
  iconKey: Nullable<string>;
  label: string;
  shortLabel: Nullable<string>;
};

export const interpolateCommandMenuItemFields = (
  item: CommandMenuItemFieldsFragment,
  commandMenuContextApi: CommandMenuContextApi,
): InterpolatedCommandMenuItemFields => {
  const iconKey = interpolateCommandMenuItemTemplate({
    label: item.icon,
    context: commandMenuContextApi,
  });

  const label =
    interpolateCommandMenuItemTemplate({
      label: item.label,
      context: commandMenuContextApi,
    }) ?? item.label;

  const shortLabel = interpolateCommandMenuItemTemplate({
    label: item.shortLabel,
    context: commandMenuContextApi,
  });

  const objectLabelSingular =
    commandMenuContextApi.objectMetadataItem?.labelSingular;
  if (
    i18n.locale === 'ar-SA' &&
    item.engineComponentKey === EngineComponentKey.CREATE_NEW_RECORD &&
    typeof objectLabelSingular === 'string' &&
    objectLabelSingular.trim() !== ''
  ) {
    const localized = `${t`Add`} ${objectLabelSingular}`;
    const target = '${capitalize(objectMetadataItem.labelSingular)}';

    return {
      iconKey,
      label: item.label === `Create new ${target}` ? localized : label,
      shortLabel: item.shortLabel === `New ${target}` ? localized : shortLabel,
    };
  }

  return { iconKey, label, shortLabel };
};
