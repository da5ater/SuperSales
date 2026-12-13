// One phone number as a key, `+<calling code><national number>`, so the same phone typed three ways (010 9999 0071,
// +20 10 9999 0071, ٠١٠٩٩٩٩٠٠٧١) is one key (#64). Pure. A value that is not a plausible phone has no key, and a
// person without a key never merges with anyone. Stored phone values are never rewritten: the key is only compared.

export type PhoneParts = { number: string | null | undefined; callingCode?: string | null; countryCode?: string | null };

// Egypt first: a phone saved with no calling code is Egyptian.
const DEFAULT_CALLING_CODE = '20';
const EGYPT = '20';
const EGYPT_MOBILE = /^1[0125]\d{8}$/;
const EGYPT_LANDLINE = /^[2-9]\d{7,8}$/;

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
    return EGYPT_MOBILE.test(national) || EGYPT_LANDLINE.test(national) ? `+${EGYPT}${national}` : null;
  }
  return full.length >= 8 && full.length <= 15 ? `+${full}` : null;
};

// What a stored number of this key ends with, for a `like "%…"` search: the national number of an Egyptian key
// (Twenty stores the national number), the last 8 digits of any other. The search only finds candidates; their
// keys are compared exactly in code.
export const keySuffix = (key: string) => (key.startsWith(`+${EGYPT}`) ? key.slice(1 + EGYPT.length) : key.slice(-8));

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
