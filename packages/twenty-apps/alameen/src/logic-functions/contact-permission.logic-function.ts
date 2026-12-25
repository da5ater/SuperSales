import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import {
  contactEligibility, permissionMethods, permissionScopes, type PermissionAnswer, type PermissionCommand, type PermissionRow,
} from 'src/decisions/contact-permission';
import { LOGIC_FUNCTION, PERSON_B63 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { activeContact, canReadProof, permissionDay, proofFields, proofIds } from 'src/jobs/contact-permission';
import { STANDARD } from 'src/make-it-ours/state';
import { userIdOfToken } from 'src/pulse/new-listings';
import { readViewerAccess } from 'src/roles/viewer';

type Person = Omit<PermissionRow, 'name' | 'reason'> & {
  name: { firstName?: string; lastName?: string } | null;
};

const fields = `id name { firstName lastName } ${proofFields} inLeadsGroup onBroadcastList`;

const handler = async ({ body }: RoutePayload<PermissionCommand>): Promise<PermissionAnswer> => {
  let locale = 'ar-SA';
  try {
    const api = createApi();
    const userId = userIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN);
    if (userId) {
      const [member] = await api.readWhereIn<{ locale: string }>('workspaceMembers', 'id locale', 'userId', [userId]);
      locale = member?.locale || locale;
    }

    const viewer = await readViewerAccess(api);
    const { object } = STANDARD.person;
    const readable = [STANDARD.person.fields.name, PERSON_B63.inLeadsGroup, PERSON_B63.onBroadcastList];
    const canWrite = viewer.canUpdate(object) && proofIds.every((id) => viewer.canUpdateField(object, id));
    const editing = body?.action === 'record' || body?.action === 'withdraw';
    if (!canReadProof(viewer) || !readable.every((id) => viewer.canReadField(object, id)) || (editing && !canWrite)) {
      return { ok: false, locale, reason: 'restricted' };
    }

    const unavailable = { ok: false, locale, reason: 'unavailable' } as const;
    if (!body || typeof body.personId !== 'string' || !body.personId || (!editing && body.action !== 'read' && body.action !== 'prepare')) return unavailable;
    const today = permissionDay();
    if (body.action === 'record' || body.action === 'withdraw') {
      if (body.action === 'record' && (!permissionMethods.includes(body.method) || !permissionScopes.includes(body.scope))) return unavailable;
      const value = body.action === 'record'
        ? { whatsappConsentAt: today, whatsappConsentHow: body.method, whatsappConsentScope: body.scope }
        : { whatsappWithdrawnAt: today };
      const written = await api.updateByValue('Person', 'People', [{ id: body.personId, value }], (patch) => patch,
        `, ${activeContact}, whatsappWithdrawnAt: { is: NULL }`);
      if (written !== 1) return unavailable;
    }

    const preparing = body.action === 'prepare';
    const people = preparing
      ? await api.readAll<Person>('people', fields, `{ ${activeContact} }`)
      : await api.readWhereIn<Person>('people', fields, 'id', [body.personId], activeContact);
    const rows = people.map<PermissionRow>((person) => ({
      ...person,
      name: [person.name?.firstName, person.name?.lastName].join(' ').trim(),
      reason: contactEligibility(person, today),
    }));
    const person = rows.find((row) => row.id === body.personId);
    if (!person) return unavailable;
    return { ok: true, locale, canWrite, person, rows: preparing ? rows : undefined };
  } catch {
    return { ok: false, locale, reason: 'unavailable' };
  }
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.contactPermission,
  name: 'contact-permission',
  description: 'Record WhatsApp permission and check eligibility for similar listings without sending messages',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/contact-permission', httpMethod: 'POST', isAuthRequired: true },
});
