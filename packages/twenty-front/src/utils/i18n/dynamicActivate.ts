import { i18n } from '@lingui/core';
import {
  APP_LOCALES,
  getLocaleTextDirection,
  SOURCE_LOCALE,
} from 'twenty-shared/translations';
import { withLatinDigits } from '~/utils/i18n/withLatinDigits';

let activationVersion = 0;

export const dynamicActivate = async (locale: keyof typeof APP_LOCALES) => {
  if (!Object.values(APP_LOCALES).includes(locale)) {
    // oxlint-disable-next-line no-console
    console.warn(`Invalid locale "${locale}", defaulting to "en"`);
    locale = SOURCE_LOCALE;
  }
  const version = ++activationVersion;
  const { messages } = await import(`../../locales/generated/${locale}.ts`);
  if (version !== activationVersion) return;

  i18n.load(locale, messages);
  i18n.activate(locale, [withLatinDigits(locale)]);

  document.documentElement.lang = locale;
  document.documentElement.dir = getLocaleTextDirection(locale);
};
