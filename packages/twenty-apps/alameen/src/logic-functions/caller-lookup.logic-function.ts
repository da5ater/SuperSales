import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { CALLER_LOOKUP, uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { guardOn, runPersonMerge } from 'src/jobs/person-merge-run';
import { asciiDigits, phoneEntries, phoneCandidates, phoneKey, phoneKeys, type Phones } from 'src/jobs/phone';
import { STANDARD } from 'src/make-it-ours/state';
import { readViewerAccess } from 'src/roles/viewer';

type Person = { mergedIntoId?: string | null; updatedAt: string; id: string; name: { firstName?: string | null; lastName?: string | null } | null; phones: Phones };
export type Caller = { id: string; name: string; ending: string | null };
export type CallerAnswer = { ok: true; matches: Caller[]; revision?: string; savedId?: string } | { ok: false; reason: string };

const candidates = (query: string, key: string | null) => {
  if (!key) {
    const pattern = JSON.stringify(`%${query.split(' ')[0]}%`);
    return [`{ name: { firstName: { ilike: ${pattern} } } }`, `{ name: { lastName: { ilike: ${pattern} } } }`];
  }
  return phoneCandidates(key);
};

type Body = Record<string, unknown>;
type Api = ReturnType<typeof createApi>;
const stale = { ok: false, reason: 'البيانات اتغيّرت. ابحث تاني قبل الحفظ.' } as const;
const validName = (name: string) => /^\p{L}[\p{L}\p{M} '’().-]*\p{L}\)?$/u.test(name) && name.length <= 100;
const phoneOf = (value: string) => value.length <= 100 && /^\+?[\d ().-]+$/.test(asciiDigits(value)) ? phoneKey({ number: value }) : null;

const changePhones = async (api: Api, person: Person, phones: Phones) => {
  const result = await api.gql<{ updatePeople: { id: string }[] }>(
    `mutation($id: UUID!, $data: PersonUpdateInput!) {
      updatePeople(filter: { id: { eq: $id }, deletedAt: { is: NULL }, mergedIntoId: { is: NULL }, ${guardOn(person.updatedAt)} }, data: $data) { id }
    }`, { id: person.id, data: { phones } });
  return result.updatePeople.length === 1;
};

const save = async (api: Api, body: Body, key: string | null, matched: Person[], matches: Caller[], revision: string): Promise<CallerAnswer> => {
  if (body.revision !== revision || body.confirmed !== true) return stale;
  if (body.action === 'merge') {
    const [keeper, duplicate] = [body.keeperId, body.duplicateId].map((id) => matched.find((row) => row.id === id));
    if (!key || !keeper || !duplicate || keeper.id === duplicate.id || keeper.mergedIntoId ||
      (duplicate.mergedIntoId && duplicate.mergedIntoId !== keeper.id)) return stale;
    const summary = await runPersonMerge(api, { now: new Date(), since: null, maxClusters: 1, budgetMs: 90_000 }, undefined, [{
      keeperId: keeper.id, duplicateId: duplicate.id, keeperVersion: keeper.updatedAt, duplicateVersion: duplicate.updatedAt,
    }]);
    return summary.merged === 1 ? { ok: true, matches: [], savedId: keeper.id } : stale;
  }
  if (body.action === 'add') {
    const person = matched.find((row) => row.id === body.personId);
    const second = typeof body.phone === 'string' ? phoneOf(body.phone) : null;
    if (!person || !second?.startsWith('+20')) return { ok: false, reason: 'اكتب رقم مصري كامل.' };
    const owners = await api.readAll<{ id: string; phones: Phones }>('people',
      'id phones { primaryPhoneNumber primaryPhoneCallingCode additionalPhones }',
      `{ deletedAt: { is: NULL }, mergedIntoId: { is: NULL }, or: [${phoneCandidates(second).join(', ')}] }`);
    if (owners.some((row) => row.id !== person.id && phoneKeys(row.phones).includes(second))) {
      return { ok: false, reason: 'الرقم ده موجود في ملف تاني. ابحث بالرقم واتأكد من صاحبه.' };
    }
    const phones = person.phones;
    if (!phoneKeys(phones).includes(second)) {
      const number = second.slice(3);
      const next = phones?.primaryPhoneNumber
        ? { ...phones, additionalPhones: [...(phones.additionalPhones ?? []), { number, countryCode: 'EG', callingCode: '+20' }] }
        : { primaryPhoneNumber: number, primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20', additionalPhones: phones?.additionalPhones ?? [] };
      if (!await changePhones(api, person, next)) return stale;
    }
    return { ok: true, matches: [], savedId: person.id };
  }
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  if (!key?.startsWith('+20') || !validName(name)) return { ok: false, reason: 'اكتب اسم المتصل ورقم مصري كامل.' };
  if (matches.some((row) => row.name.toLowerCase() === name.toLowerCase())) return { ok: false, reason: 'فيه ملف بنفس الاسم والرقم. اتأكد من الاسم الكامل الأول.' };
  const transfer = body.action === 'reassign' && matched.length === 1 && matched[0].id === body.previousId;
  if (!transfer && body.action !== (matched.length ? 'share' : 'create')) return stale;
  const [firstName, ...rest] = name.split(' ');
  const id = uid(JSON.stringify(['caller', revision, key, name.toLowerCase()]));
  await api.gql('mutation($data: PersonCreateInput!) { createPerson(data: $data) { id } }', {
    data: { id, name: { firstName, lastName: rest.join(' ') }, phones: { primaryPhoneNumber: key.slice(3), primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG' } },
  });
  if (transfer) {
    const [primary, ...others] = phoneEntries(matched[0].phones).filter((entry) => entry.key !== key);
    try {
      if (await changePhones(api, matched[0], {
        primaryPhoneNumber: primary?.number ?? '', primaryPhoneCallingCode: primary?.callingCode ?? '', primaryPhoneCountryCode: primary?.countryCode ?? '',
        additionalPhones: others.map(({ number, callingCode, countryCode }) => ({ number, callingCode, countryCode })),
      })) return { ok: true, matches: [], savedId: id };
    } catch {
      // Two record writes cannot be committed together by Twenty.
    }
    return { ok: false, reason: 'اتسجّل المتصل الجديد. راجع الرقم في الملف القديم قبل ما تكمل.' };
  }
  return { ok: true, matches: [], savedId: id };
};

const handler = async (event: RoutePayload<Body>): Promise<CallerAnswer> => {
  const raw = event.body?.query;
  const query = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  const key = phoneOf(query);
  if (query.length > 100 || (!key && !validName(query))) {
    return { ok: false, reason: 'اكتب اسم من حرفين على الأقل أو رقم تليفون كامل.' };
  }

  const api = createApi();
  const viewer = await readViewerAccess(api);
  if (!viewer.canRead(STANDARD.person.object)) return { ok: false, reason: 'مش مسموح لك تشوف سجل الناس.' };

  const body = event.body ?? {};
  const mergeReview = body.action === 'merge' || (body.action === undefined && body.review === 'merge');
  const editing = mergeReview || body.review === true || body.action !== undefined;
  if ((mergeReview || body.action !== undefined) && (!viewer.canUpdate(STANDARD.person.object) ||
    (mergeReview && !viewer.canSoftDelete?.(STANDARD.person.object)))) {
    return { ok: false, reason: 'مش مسموح لك تعدّل الملفات دي.' };
  }
  try {
    const people = await api.readAll<Person>(
      'people',
      editing ? 'id updatedAt mergedIntoId name { firstName lastName } phones { primaryPhoneNumber primaryPhoneCountryCode primaryPhoneCallingCode additionalPhones }'
        : 'id name { firstName lastName } phones { primaryPhoneNumber primaryPhoneCallingCode additionalPhones }',
      `{ deletedAt: { is: NULL }, ${mergeReview ? '' : 'mergedIntoId: { is: NULL }, '}or: [${candidates(query, key).join(', ')}] }`,
    );
    const matches: Caller[] = [];
    const matched: Person[] = [];
    for (const person of people) {
      const name = [person.name?.firstName, person.name?.lastName].filter(Boolean).join(' ').trim().replace(/\s+/g, ' ');
      const keys = phoneKeys(person.phones);
      if (key ? !keys.includes(key) : !name.toLowerCase().includes(query.toLowerCase())) continue;
      matched.push(person);
      matches.push({ id: person.id, name, ending: (key ?? keys[0])?.slice(-4) ?? null });
    }
    if (matches.length > 20) return { ok: false, reason: 'فيه أكتر من ٢٠ نتيجة. اكتب الاسم بالكامل أو رقم التليفون.' };
    if (!editing) return { ok: true, matches };
    const revision = uid(JSON.stringify([mergeReview, key ?? query, matched.map((row) => [row.id, row.updatedAt]).sort()]));
    if (body.action === undefined) return { ok: true, matches, revision };
    return await save(api, body, key, matched, matches, revision);
  } catch {
    if (body.action !== undefined) return { ok: false, reason: 'مش متأكدين إن الحفظ تم. ابحث تاني قبل ما تحاول.' };
    return { ok: false, reason: 'مقدرناش نبحث دلوقتي. جرّب تاني.' };
  }
};

export default defineLogicFunction({
  universalIdentifier: CALLER_LOOKUP.route,
  name: 'caller-lookup',
  description: 'البحث عن المتصل بالاسم أو التليفون من غير عرض سجلّه',
  timeoutSeconds: 120,
  handler,
  httpRouteTriggerSettings: { path: '/caller-lookup', httpMethod: 'POST', isAuthRequired: true },
});
