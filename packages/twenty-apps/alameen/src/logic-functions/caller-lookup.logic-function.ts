import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { CALLER_LOOKUP } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { asciiDigits, keySuffixes, phoneKey, phoneKeys, type Phones } from 'src/jobs/phone';
import { STANDARD } from 'src/make-it-ours/state';
import { readViewerAccess } from 'src/roles/viewer';

type Person = { id: string; name: { firstName?: string | null; lastName?: string | null } | null; phones: Phones };
export type Caller = { id: string; name: string; ending: string | null };
export type CallerAnswer = { ok: true; matches: Caller[] } | { ok: false; reason: string };

const candidates = (query: string, key: string | null) => {
  if (!key) {
    const pattern = JSON.stringify(`%${query.split(' ')[0]}%`);
    return [`{ name: { firstName: { ilike: ${pattern} } } }`, `{ name: { lastName: { ilike: ${pattern} } } }`];
  }
  const eastern = key.slice(-4).replace(/\d/g, (digit) => String.fromCharCode(0x06f0 + Number(digit)));
  return [...keySuffixes(key), eastern].flatMap((suffix) => {
    const pattern = JSON.stringify(`%${suffix.split('').join('%')}%`);
    return [`{ phones: { primaryPhoneNumber: { like: ${pattern} } } }`, `{ phones: { additionalPhones: { like: ${pattern} } } }`];
  });
};

const handler = async (event: RoutePayload<{ query?: unknown }>): Promise<CallerAnswer> => {
  const raw = event.body?.query;
  const query = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  const key = /^\+?[\d ().-]+$/.test(asciiDigits(query)) ? phoneKey({ number: query }) : null;
  if (query.length > 100 || (!key && !/^\p{L}[\p{L}\p{M} '’().-]*\p{L}\)?$/u.test(query))) {
    return { ok: false, reason: 'اكتب اسم من حرفين على الأقل أو رقم تليفون كامل.' };
  }

  const api = createApi();
  const viewer = await readViewerAccess(api);
  if (!viewer.canRead(STANDARD.person.object)) return { ok: false, reason: 'مش مسموح لك تشوف سجل الناس.' };

  try {
    const people = await api.readAll<Person>(
      'people',
      'id name { firstName lastName } phones { primaryPhoneNumber primaryPhoneCallingCode additionalPhones }',
      `{ deletedAt: { is: NULL }, mergedIntoId: { is: NULL }, or: [${candidates(query, key).join(', ')}] }`,
    );
    const matches: Caller[] = [];
    for (const person of people) {
      const name = [person.name?.firstName, person.name?.lastName].filter(Boolean).join(' ').trim().replace(/\s+/g, ' ');
      const keys = phoneKeys(person.phones);
      if (key ? !keys.includes(key) : !name.toLowerCase().includes(query.toLowerCase())) continue;
      matches.push({ id: person.id, name, ending: (key ?? keys[0])?.slice(-4) ?? null });
    }
    if (matches.length > 20) return { ok: false, reason: 'فيه أكتر من ٢٠ نتيجة. اكتب الاسم بالكامل أو رقم التليفون.' };
    return { ok: true, matches };
  } catch {
    return { ok: false, reason: 'مقدرناش نبحث دلوقتي. جرّب تاني.' };
  }
};

export default defineLogicFunction({
  universalIdentifier: CALLER_LOOKUP.route,
  name: 'caller-lookup',
  description: 'البحث عن المتصل بالاسم أو التليفون من غير عرض سجلّه',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/caller-lookup', httpMethod: 'POST', isAuthRequired: true },
});
