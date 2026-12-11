import { parseDate } from '~/utils/date-utils';
import { getAppIntlLocale } from '~/utils/i18n/getAppIntlLocale';

export const formatToHumanReadableMonth = (
  date: Date | string,
  timeZone: string,
) => {
  const parsedJSDate = parseDate(date);

  return new Intl.DateTimeFormat(getAppIntlLocale(), {
    month: 'short',
    timeZone: timeZone,
  }).format(parsedJSDate);
};

export const formatToHumanReadableDay = (
  date: Date | string,
  timeZone: string,
) => {
  const parsedJSDate = parseDate(date);

  return new Intl.DateTimeFormat(getAppIntlLocale(), {
    day: 'numeric',
    timeZone: timeZone,
  }).format(parsedJSDate);
};

export const formatToHumanReadableTime = (
  date: Date | string,
  timeZone: string,
) => {
  const parsedJSDate = parseDate(date);

  return new Intl.DateTimeFormat(getAppIntlLocale(), {
    hour: 'numeric',
    minute: 'numeric',
    timeZone: timeZone,
  }).format(parsedJSDate);
};
