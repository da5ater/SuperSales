import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { AREA, LISTING, LOGIC_FUNCTION_B16, PROPERTY } from 'src/ids';
import { createApi, isPermissionDenied } from 'src/jobs/api';
import { phoneCandidates, phoneKey, phoneKeys, type Phones } from 'src/jobs/phone';
import { STANDARD } from 'src/make-it-ours/state';
import { parseOwnerCalled, planOwnerCalled } from 'src/quick-add/owner-called';
import { readViewerAccess } from 'src/roles/viewer';

// POST /s/owner-called (B16): the مالك كلمنا quick-add. `{ action: 'form' }` answers the areas for the form,
// `{ action: 'save', ... }` makes the owner (or reuses the person with that phone), the property and the listing.
// It runs with the caller's role, so it asks first what the caller may do and selects only fields a salesperson reads.

type Api = ReturnType<typeof createApi>;
type Body = Record<string, unknown> & { action?: unknown };
type Found = { id: string; name: { firstName?: string; lastName?: string } | null; sellerStage: string | null; lostReason: string | null; phones: Phones };

const PERSON_OBJECT = STANDARD.person.object;
const NOT_ALLOWED = { ok: false, reason: 'مش مسموحلك تسجّل مالك وعقار وعرض' } as const;
const PERMISSION_REASON = 'مش مسموحلك تعمل ده';

const readAreas = async (api: Api) => {
  const areas = await api.readAll<{ id: string; name: string | null }>('areas', 'id name');
  return areas.map(({ id, name }) => ({ id, name: name ?? '' })).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
};

const findOwners = async (api: Api, key: string) => {
  const or = phoneCandidates(key);
  const people = await api.readAll<Found>(
    'people',
    'id name { firstName lastName } sellerStage lostReason phones { primaryPhoneNumber primaryPhoneCountryCode primaryPhoneCallingCode additionalPhones }',
    `{ deletedAt: { is: NULL }, mergedIntoId: { is: NULL }, or: [${or.join(', ')}] }`,
  );
  return people.filter((person) => phoneKeys(person.phones).includes(key));
};

const create = async (api: Api, singular: string, data: Record<string, unknown>): Promise<string> => {
  const result = await api.gql<Record<string, { id: string }>>(`mutation($data: ${singular[0].toUpperCase()}${singular.slice(1)}CreateInput!) { create${singular[0].toUpperCase()}${singular.slice(1)}(data: $data) { id } }`, { data });
  return Object.values(result)[0].id;
};

const handler = async (event: RoutePayload<Body>) => {
  const body = event.body ?? {};
  const api = createApi();
  const viewer = await readViewerAccess(api);

  if (body.action === 'form') {
    return { areas: viewer.canRead(AREA.object) ? await readAreas(api).catch((error) => (isPermissionDenied(error) ? [] : Promise.reject(error))) : [] };
  }
  if (body.action !== 'save') return { ok: false, reason: 'الطلب مش مظبوط' };

  const parsed = parseOwnerCalled(body);
  if (!parsed.ok) return parsed;
  const { input } = parsed;

  const needs = [PERSON_OBJECT, PROPERTY.object, LISTING.object];
  if (!needs.every((object) => viewer.canRead(object) && viewer.canUpdate(object))) return NOT_ALLOWED;

  // What is already saved, so a failure halfway can say so (the seats cannot delete).
  const saved: { personId?: string; propertyId?: string } = {};
  let reusedPerson = false;
  try {
    const owners = await findOwners(api, phoneKey({ number: input.phone }) as string);
    if (owners.length > 1) return { ok: false, reason: 'الرقم مشترك. اتأكد من المالك وافتح ملفه من «مين بيتصل؟».' };
    const existing = owners[0] ?? null;
    const storedName = [existing?.name?.firstName, existing?.name?.lastName].filter(Boolean).join(' ');
    const normalize = (name: string) => name.trim().replace(/\s+/g, ' ').normalize('NFC').toLowerCase();
    if (existing && normalize(storedName) !== normalize(input.ownerName)) {
      return { ok: false, reason: 'الرقم باسم مختلف. اتأكد من صاحبه من «مين بيتصل؟» قبل تسجيل العرض.' };
    }
    const areaName = input.areaId ? ((await api.readAll<{ id: string; name: string | null }>('areas', 'id name', `{ id: { eq: ${JSON.stringify(input.areaId)} } }`))[0]?.name ?? null) : null;
    if (input.areaId && areaName === null) return { ok: false, reason: 'المنطقة مش موجودة' };
    const plan = planOwnerCalled(input, existing && { id: existing.id, sellerStage: existing.sellerStage, lostReason: existing.lostReason }, areaName);

    if ('reuse' in plan.person) {
      saved.personId = plan.person.reuse;
      reusedPerson = true;
      if (plan.person.sellerStage) {
        await api.gql(`mutation($id: UUID!, $data: PersonUpdateInput!) { updatePerson(id: $id, data: $data) { id } }`, { id: plan.person.reuse, data: { sellerStage: plan.person.sellerStage } });
      }
    } else {
      saved.personId = await create(api, 'person', plan.person.create);
    }

    const { areaId, ...propertyFields } = plan.property;
    saved.propertyId = await create(api, 'property', { ...propertyFields, ...(areaId ? { areaId } : {}) });
    const listingId = await create(api, 'listing', { ...plan.listing, propertyId: saved.propertyId, ownerId: saved.personId });

    return { ok: true, listingId, propertyId: saved.propertyId, personId: saved.personId, reusedPerson };
  } catch (error) {
    const reason = isPermissionDenied(error) ? PERMISSION_REASON : 'حصلت مشكلة وإحنا بنسجّل';
    if (!saved.personId) return { ok: false, reason };
    // Nothing is deleted here: the person (and property) stay, and the ids say where to pick up.
    const done = reusedPerson ? 'المالك كان موجود' : 'اتسجّل المالك';
    return { ok: false, reason: `${reason}. ${done}${saved.propertyId ? ' والعقار' : ''} بس العرض ماتسجلش`, ...saved };
  }
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B16.ownerCalled,
  name: 'owner-called',
  description: 'مالك كلمنا: بيسجّل المالك والعقار والعرض مرة واحدة',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/owner-called', httpMethod: 'POST', isAuthRequired: true },
});
