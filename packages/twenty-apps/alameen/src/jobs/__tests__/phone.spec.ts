import { describe, expect, it } from 'vitest';

import { keySuffixes, phoneKey, phoneKeys } from 'src/jobs/phone';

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
    ['foreign with its code', { number: '501112233', callingCode: '+966' }, '+966501112233'],
    ['foreign international', { number: '+966 50 111 2233' }, '+966501112233'],
    ['Egyptian mobile of a wrong prefix', { number: '01499990071' }, null],
    ['too short', { number: '123' }, null],
    ['letters only', { number: 'n/a' }, null],
    ['empty', { number: '' }, null],
    ['null', { number: null }, null],
    ['foreign too long', { number: '+1234567890123456' }, null],
    ['Cairo local typed without its area code', { number: '2345 6789', callingCode: '+20' }, null],
    ['Alexandria local typed without its area code', { number: '456 7890', callingCode: '+20' }, null],
    ['Alexandria with its code (the length of a Cairo local)', { number: '03 4567890', callingCode: '+20' }, null],
    ['placeholder: zeros', { number: '01000000000' }, null],
    ['placeholder: ones', { number: '01111111111' }, null],
    ['placeholder: one digit after the prefix', { number: '01277777777' }, null],
    ['placeholder: ascending run', { number: '01234567890' }, null],
    ['placeholder: run after the prefix', { number: '01012345678' }, null],
    ['placeholder: descending run', { number: '01098765432' }, null],
    ['placeholder: foreign repeated digits', { number: '+966 55 5555 5555' }, null],
  ])('%s', (_, parts, key) => {
    expect(phoneKey(parts)).toBe(key);
  });

  it('gives one key for the three ways the same phone is typed', () => {
    const keys = [{ number: '010 9999 0071' }, { number: '1099990071', callingCode: '+20' }, { number: '+201099990071' }].map(phoneKey);
    expect(new Set(keys).size).toBe(1);
  });

  it('searches by the last 4 digits, ASCII and Arabic-Indic', () => {
    expect(keySuffixes('+201099990071')).toEqual(['0071', '٠٠٧١']);
    expect(keySuffixes('+966501234567')).toEqual(['4567', '٤٥٦٧']);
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
