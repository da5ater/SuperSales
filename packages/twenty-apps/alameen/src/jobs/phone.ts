// One phone number as a key, `+<calling code><national number>`, so the same phone typed three ways (010 9999 0071,
// +20 10 9999 0071, ٠١٠٩٩٩٩٠٠٧١) is one key (#64). Pure. A value that is not a plausible phone has no key, and a
// person without a key never merges with anyone. Stored phone values are never rewritten: the key is only compared.

export type PhoneParts = { number: string | null | undefined; callingCode?: string | null; countryCode?: string | null };

// Egypt first: a phone saved with no calling code is Egyptian.
const DEFAULT_CALLING_CODE = '20';
const EGYPT = '20';
const EGYPT_MOBILE = /^1[0125]\d{8}$/;
// A landline only with its area code, 9 digits: Cairo and Giza 2 + 8, every governorate's two-digit code (Desouk 47)
// + 7. A local number typed without its code (8 digits in Cairo, 7 elsewhere) would collide across areas, so it has
// no key. Alexandria (3 + 7 = 8 digits) is left out with them: its full numbers have the length of a Cairo local.
const EGYPT_LANDLINE = /^[2-9]\d{8}$/;

// A placeholder typed to get past a required field: the last 8 digits all one digit (01000000000), or a run up or
// down (01234567890, 9876…).
export const isPlaceholder = (digits: string) => {
  const tail = digits.slice(-8);
  if (/^(\d)\1+$/.test(tail)) return true;
  const steps = [...digits].slice(1).map((d, i) => (Number(d) - Number(digits[i]) + 10) % 10);
  return steps.length >= 7 && (steps.every((step) => step === 1) || steps.every((step) => step === 9));
};

// Arabic-Indic (٠-٩) and Eastern Arabic-Indic (۰-۹) digits to ASCII.
export const asciiDigits = (text: string) =>
  text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

export const phoneKey = ({ number, callingCode }: PhoneParts): string | null => {
  const typed = asciiDigits(number ?? '').replace(/[^\d+]/g, '');
  if (!typed.replace(/\+/g, '')) return null;

  const code = asciiDigits(callingCode ?? '').replace(/\D/g, '') || DEFAULT_CALLING_CODE;
  let full: string;
  if (typed.startsWith('+')) full = typed.replace(/\D/g, '');
  else if (typed.startsWith('00')) full = typed.slice(2).replace(/\D/g, '');
  else {
    const digits = typed.replace(/\D/g, '');
    // 2010… with no + is an Egyptian number written in full, not a national number starting with 20.
    full = code === EGYPT && digits.startsWith(EGYPT) && digits.length === 12 ? digits : `${code}${digits.replace(/^0+/, '')}`;
  }

  if (full.startsWith(EGYPT)) {
    const national = full.slice(EGYPT.length).replace(/^0/, '');
    if (isPlaceholder(national) || isPlaceholder(national.slice(2))) return null;
    return EGYPT_MOBILE.test(national) || EGYPT_LANDLINE.test(national) ? `+${EGYPT}${national}` : null;
  }
  return full.length >= 8 && full.length <= 15 && !isPlaceholder(full.slice(-8)) ? `+${full}` : null;
};

// What a stored number of this key ends with, for a `like "%…"` search: its last 4 digits, in ASCII and in
// Arabic-Indic, so a number stored formatted ("010 9999 0071") or in Arabic digits is found too. The search only
// finds candidates; their keys are compared exactly in code.
export const keySuffixes = (key: string) => {
  const last = key.slice(-4);
  return [last, last.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)))];
};

export type Phones = {
  primaryPhoneNumber: string | null;
  primaryPhoneCountryCode: string | null;
  primaryPhoneCallingCode: string | null;
  additionalPhones: { number: string | null; countryCode: string | null; callingCode: string | null }[] | null;
} | null;

// Every phone of a person, primary first, each with its key (null when it has none).
export const phoneEntries = (phones: Phones) => {
  if (!phones) return [];
  const primary = phones.primaryPhoneNumber
    ? [{ number: phones.primaryPhoneNumber, countryCode: phones.primaryPhoneCountryCode, callingCode: phones.primaryPhoneCallingCode }]
    : [];
  return [...primary, ...(phones.additionalPhones ?? [])]
    .filter((p) => p.number)
    .map((p) => ({ number: p.number as string, countryCode: p.countryCode ?? null, callingCode: p.callingCode ?? null, key: phoneKey(p) }));
};

// A person's keys: primary and every additional phone, each once.
export const phoneKeys = (phones: Phones): string[] => [
  ...new Set(phoneEntries(phones).flatMap((p) => (p.key ? [p.key] : []))),
];

export const phoneCandidates = (key: string) => {
  // Each digit can use a different script. Two positions keep the filter to nine pairs per field.
  const forms = (digit: string) => ['0', '٠', '۰'].map((zero) => String.fromCharCode(zero.charCodeAt(0) + Number(digit)));
  const pairs = forms(key.slice(-2, -1)).flatMap((first) => forms(key.slice(-1)).map((last) => `%${first}%${last}%`));
  return pairs.flatMap((pair) => {
    const pattern = JSON.stringify(pair);
    return [`{ phones: { primaryPhoneNumber: { like: ${pattern} } } }`, `{ phones: { additionalPhones: { like: ${pattern} } } }`];
  });
};
