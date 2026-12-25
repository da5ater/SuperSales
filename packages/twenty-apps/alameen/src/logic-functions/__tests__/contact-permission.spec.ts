import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { contactEligibility, type PermissionAnswer, type PermissionCommand } from 'src/decisions/contact-permission';
import { PERSON_B63 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { checkContactPermission } from 'src/jobs/contact-permission';
import route from 'src/logic-functions/contact-permission.logic-function';

const proof = {
  whatsappConsentAt: '2026-12-24', whatsappConsentHow: 'CALL', whatsappConsentScope: 'SIMILAR_LISTINGS', whatsappWithdrawnAt: null,
};
const today = '2026-12-25';

describe('similar listing permission', () => {
  it('requires dated, scoped evidence even for a member of both lists', () => {
    const member = { ...proof, inLeadsGroup: true, onBroadcastList: true };
    expect(contactEligibility(member, today)).toBe('eligible');
    for (const field of Object.keys(proof)) {
      expect(contactEligibility({ ...member, [field]: undefined }, today)).toBe('missing');
    }
    expect(contactEligibility({ ...member, whatsappConsentScope: 'REQUEST_ONLY' }, today)).toBe('requestOnly');
    expect(contactEligibility({ ...member, whatsappConsentScope: 'OTHER' }, today)).toBe('invalid');
    expect(contactEligibility({ ...member, whatsappConsentHow: 'UNKNOWN' }, today)).toBe('invalid');
    for (const day of ['2026-12-26', '2026-02-29', 'invalid']) {
      expect(contactEligibility({ ...member, whatsappConsentAt: day }, today)).toBe('invalid');
    }
    expect(contactEligibility({ ...member, whatsappWithdrawnAt: today }, today)).toBe('withdrawn');
  });
});

const state = vi.hoisted(() => ({
  person: {} as Record<string, unknown>,
  list: vi.fn(),
  blocked: '',
  writable: true,
}));
vi.mock('src/jobs/api', () => ({
  createApi: () => ({
    readWhereIn: async (type: string) => type === 'workspaceMembers' ? [{ locale: 'en' }] : [state.person],
    readAll: state.list,
    updateByValue: async (_single: string, _plural: string, changes: { value: object }[], patch: (value: object) => object, guard: string) => {
      if (state.person.whatsappWithdrawnAt && guard.includes('whatsappWithdrawnAt: { is: NULL }')) return 0;
      Object.assign(state.person, patch(changes[0].value));
      return 1;
    },
  }),
}));
vi.mock('src/roles/viewer', () => ({
  readViewerAccess: async () => ({
    canRead: () => true,
    canReadField: (_: string, id: string) => id !== state.blocked,
    canUpdate: () => state.writable,
    canUpdateField: () => true,
  }),
}));
vi.mock('src/pulse/new-listings', () => ({ userIdOfToken: () => 'actor' }));

const request = (body: PermissionCommand) =>
  route.config.handler({ body } as Parameters<typeof route.config.handler>[0]) as Promise<PermissionAnswer>;
const prepare = { personId: 'buyer', action: 'prepare' } as const;
const record = { personId: 'buyer', action: 'record', scope: 'SIMILAR_LISTINGS', method: 'CALL' } as const;

describe('permission on the buyer record', () => {
  beforeEach(() => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-24T22:30:00Z'));
    state.person = { id: 'buyer', whatsappWithdrawnAt: null, inLeadsGroup: false, onBroadcastList: false };
    state.list.mockReset().mockImplementation(async () => [state.person]);
    state.blocked = '';
    state.writable = true;
  });
  afterEach(() => { vi.useRealTimers(); });

  it('records today in Cairo without enrolling, then blocks a stale grant and reads the withdrawal on every preparation', async () => {
    expect(await request({ ...record, scope: 'REQUEST_ONLY' })).toMatchObject({ person: { reason: 'requestOnly' } });
    expect(await request(record)).toMatchObject({ locale: 'en', person: { ...proof, whatsappConsentAt: today, inLeadsGroup: false, onBroadcastList: false } });
    expect(await request(prepare)).toMatchObject({ rows: [{ reason: 'eligible' }] });
    state.person.onBroadcastList = true;
    expect(await request({ personId: 'buyer', action: 'withdraw' })).toMatchObject({ person: { whatsappWithdrawnAt: today } });
    expect(await request(record)).toMatchObject({ ok: false });
    expect(await request(prepare)).toMatchObject({ rows: [{ reason: 'withdrawn', onBroadcastList: true, whatsappConsentHow: 'CALL' }] });
  });

  it('checks fresh evidence for the exact purpose and denies missing, restricted or withdrawn proof', async () => {
    const api = createApi();
    expect(await checkContactPermission(api, 'buyer', 'HOME_VALUE')).toBe(false);
    await request(record);
    expect(await checkContactPermission(api, 'buyer', 'HOME_VALUE')).toBe(false);
    expect(await checkContactPermission(api, 'buyer', 'SIMILAR_LISTINGS')).toBe(true);
    expect(await request({ ...record, scope: 'HOME_VALUE' })).toMatchObject({ person: { reason: 'differentScope' } });
    expect(await checkContactPermission(api, 'buyer', 'HOME_VALUE')).toBe(true);
    expect(await checkContactPermission(api, 'buyer', 'SIMILAR_LISTINGS')).toBe(false);
    state.blocked = PERSON_B63.whatsappConsentScope;
    expect(await checkContactPermission(api, 'buyer', 'HOME_VALUE')).toBe(false);
    state.blocked = '';
    await request({ personId: 'buyer', action: 'withdraw' });
    expect(await checkContactPermission(api, 'buyer', 'HOME_VALUE')).toBe(false);
    vi.spyOn(api, 'readWhereIn').mockRejectedValueOnce(new Error('offline'));
    expect(await checkContactPermission(api, 'buyer', 'HOME_VALUE')).toBe(false);
  });

  it('distinguishes no eligible people, missing access and a failed read without exposing earlier results', async () => {
    state.writable = false;
    expect(await request(record)).toMatchObject({ ok: false, reason: 'restricted' });
    expect(await request(prepare)).toMatchObject({ ok: true, canWrite: false, rows: [{ reason: 'missing' }] });
    state.list.mockRejectedValueOnce(new Error('offline'));
    expect(await request(prepare)).toEqual({ ok: false, locale: 'en', reason: 'unavailable' });
    state.blocked = PERSON_B63.whatsappWithdrawnAt;
    expect(await request(prepare)).toEqual({ ok: false, locale: 'en', reason: 'restricted' });
    expect(state.list).toHaveBeenCalledTimes(2);
  });
});
