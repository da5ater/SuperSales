import { describe, expect, it } from 'vitest';

import { keySuffix, phoneKey, phoneKeys } from 'src/jobs/phone';

describe('phoneKey', () => {
  it.each([
    ['national with trunk 0, no code', { number: '01099990071' }, '+201099990071'],
    ['national without trunk 0, +20', { number: '1099990071', callingCode: '+20' }, '+201099990071'],
    ['spaces and dashes', { number: '010 9999-0071', callingCode: '+20' }, '+201099990071'],
    ['+ international', { number: '+20 10 9999 0071' }, '+201099990071'],
    ['+ international with a trunk 0 after the code', { number: '+20 010 9999 0071' }, '+201099990071'],
    ['00 international', { number: '0020 1099990071', callingCode: '+966' }, '+201099990071'],
    ['20… typed without +', { number: '201099990071', callingCode: '+20' }, '+201099990071'],
    ['20… typed without + and no code', { number: '201099990071', callingCode: '' }, '+201099990071'],
    ['Arabic-Indic digits', { number: '٠١٠٩٩٩٩٠٠٧١' }, '+201099990071'],
    ['Eastern Arabic-Indic digits', { number: '۰۱۰۹۹۹۹۰۰۷۱' }, '+201099990071'],
    ['Desouk landline', { number: '047 322 3344', callingCode: '+20' }, '+20473223344'],
    ['Cairo landline', { number: '02 2345 6789' }, '+20223456789'],
    ['foreign with its code', { number: '501234567', callingCode: '+966' }, '+966501234567'],
    ['foreign international', { number: '+966 50 123 4567' }, '+966501234567'],
    ['Egyptian mobile of a wrong prefix', { number: '01499990071' }, null],
    ['too short', { number: '123' }, null],
    ['letters only', { number: 'n/a' }, null],
    ['empty', { number: '' }, null],
    ['null', { number: null }, null],
    ['foreign too long', { number: '+1234567890123456' }, null],
  ])('%s', (_, parts, key) => {
    expect(phoneKey(parts)).toBe(key);
  });

  it('gives one key for the three ways the same phone is typed', () => {
    const keys = [{ number: '010 9999 0071' }, { number: '1099990071', callingCode: '+20' }, { number: '+201099990071' }].map(phoneKey);
    expect(new Set(keys).size).toBe(1);
  });

  it('searches Egyptian keys by the national number Twenty stores, others by their last 8 digits', () => {
    expect(keySuffix('+201099990071')).toBe('1099990071');
    expect(keySuffix('+966501234567')).toBe('01234567');
  });

  it('collects every key of a person, primary and additional, each once and none for junk', () => {
    expect(
      phoneKeys({
        primaryPhoneNumber: '1099990071',
        primaryPhoneCallingCode: '+20',
        primaryPhoneCountryCode: 'EG',
        additionalPhones: [
          { number: '01099990071', callingCode: '', countryCode: '' },
          { number: '1099990072', callingCode: '+20', countryCode: 'EG' },
          { number: 'x', callingCode: '+20', countryCode: 'EG' },
        ],
      }),
    ).toEqual(['+201099990071', '+201099990072']);
    expect(phoneKeys(null)).toEqual([]);
  });
});
