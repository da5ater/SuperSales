import { i18n } from '@lingui/core';
import { SOURCE_LOCALE } from 'twenty-shared/translations';

import { withLatinDigits } from '~/utils/i18n/withLatinDigits';

// For Intl and toLocale*String calls outside Lingui: the app's language with
// Latin digits, never the browser's language.
export const getAppIntlLocale = () =>
  withLatinDigits(i18n.locale || SOURCE_LOCALE);
