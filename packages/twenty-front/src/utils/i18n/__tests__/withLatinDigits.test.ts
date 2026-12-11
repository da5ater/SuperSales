import { i18n } from '@lingui/core';

import { dynamicActivate } from '~/utils/i18n/dynamicActivate';

const ARABIC_INDIC_DIGITS = /[٠-٩]/;

describe('Latin digits', () => {
  it('formats numbers with Latin digits in Arabic', async () => {
    await dynamicActivate('ar-SA');

    const formatted = i18n.number(1234567);

    expect(formatted).not.toMatch(ARABIC_INDIC_DIGITS);
    expect(formatted.replace(/\D/g, '')).toBe('1234567');
  });

  it('formats dates with Latin digits in Arabic', async () => {
    await dynamicActivate('ar-SA');

    expect(i18n.date(new Date(Date.UTC(2026, 11, 9)))).not.toMatch(
      ARABIC_INDIC_DIGITS,
    );
  });
});
