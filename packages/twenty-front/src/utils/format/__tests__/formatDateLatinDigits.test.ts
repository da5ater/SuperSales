import { dynamicActivate } from '~/utils/i18n/dynamicActivate';
import {
  formatToHumanReadableDay,
  formatToHumanReadableTime,
} from '~/utils/format/formatDate';

const ARABIC_INDIC_DIGITS = /[٠-٩]/;

describe('formatDate in Arabic', () => {
  it('formats the day and time in the app language with Latin digits', async () => {
    await dynamicActivate('ar-SA');
    const date = new Date(Date.UTC(2026, 11, 9, 14, 30));

    const day = formatToHumanReadableDay(date, 'UTC');
    const time = formatToHumanReadableTime(date, 'UTC');

    expect(day).toBe('9');
    expect(time).not.toMatch(ARABIC_INDIC_DIGITS);
    // The app language, not the browser's: Arabic writes the afternoon as م.
    expect(time).toContain('م');
  });
});
