import { describe, expect, it, vi } from 'vitest';

import { type DecisionItem, type DecisionSpec, defineModule } from 'src/command-center/contract';
import { act, readQueue } from 'src/decisions/io';
import { DECISION_MARK } from 'src/ids';
import { NO_ACCESS, readViewerAccess, toViewerAccess, userWorkspaceIdOfToken, type ViewerAccess, type ViewerData } from 'src/roles/viewer';

const token = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`;

const data = (over: Partial<{ read: boolean | null; update: boolean | null; restrictedFields: unknown }> = {}): ViewerData => ({
  currentUser: {
    currentUserWorkspace: {
      objectsPermissions: [
        {
          objectMetadataId: 'm-listing',
          canReadObjectRecords: 'read' in over ? over.read! : true,
          canUpdateObjectRecords: 'update' in over ? over.update! : false,
          restrictedFields: 'restrictedFields' in over ? over.restrictedFields : { 'f-bottom': { canRead: false, canUpdate: false } },
        },
      ],
    },
  },
  objects: {
    edges: [
      {
        node: {
          id: 'm-listing',
          universalIdentifier: 'u-listing',
          fieldsList: [
            { id: 'f-bottom', universalIdentifier: 'u-bottom' },
            { id: 'f-asking', universalIdentifier: 'u-asking' },
          ],
        },
      },
    ],
  },
});

describe('toViewerAccess', () => {
  it('takes the effective upload permission only from the signed-in workspace flags', () => {
    const permissions = data({ update: true });
    for (const flags of [undefined, null, [], ['DOWNLOAD_FILE'], 'UPLOAD_FILE', { UPLOAD_FILE: true }]) {
      permissions.currentUser!.currentUserWorkspace!.permissionFlags = flags;
      expect(toViewerAccess(permissions).canUploadFiles).toBe(false);
    }
    permissions.currentUser!.currentUserWorkspace!.permissionFlags = ['UPLOAD_FILE'];
    expect(toViewerAccess(permissions).canUploadFiles).toBe(true);
  });

  it('requires an explicit soft-delete grant on the requested object', () => {
    const permissions = data({ update: true });
    expect(toViewerAccess(permissions).canSoftDelete?.('u-listing')).toBe(false);
    permissions.currentUser!.currentUserWorkspace!.objectsPermissions![0].canSoftDeleteObjectRecords = true;
    expect(toViewerAccess(permissions).canSoftDelete?.('u-listing')).toBe(true);
    expect(toViewerAccess(permissions).canSoftDelete?.('u-person')).toBe(false);
  });

  it('maps the caller\'s rights to universal ids', () => {
    const viewer = toViewerAccess(data());

    expect(viewer.canRead('u-listing')).toBe(true);
    expect(viewer.canUpdate('u-listing')).toBe(false);
    expect(viewer.canReadField('u-listing', 'u-asking')).toBe(true);
    expect(viewer.canReadField('u-listing', 'u-bottom')).toBe(false);
  });

  it('reads an object the answer does not list, or a null right, as no access', () => {
    const viewer = toViewerAccess(data({ read: null, update: null }));

    expect(viewer.canRead('u-listing')).toBe(false);
    expect(viewer.canUpdate('u-listing')).toBe(false);
    expect(viewer.canReadField('u-listing', 'u-asking')).toBe(false);
    expect(toViewerAccess(data()).canRead('u-deal')).toBe(false);
  });

  it('hides every field of an object whose restriction names a field it cannot map', () => {
    const viewer = toViewerAccess(data({ restrictedFields: { 'f-unknown': { canRead: false } } }));

    expect(viewer.canRead('u-listing')).toBe(true);
    expect(viewer.canReadField('u-listing', 'u-asking')).toBe(false);
    expect(toViewerAccess(data({ restrictedFields: 'odd' })).canReadField('u-listing', 'u-asking')).toBe(false);
  });

  it('keeps a field restricted only for update readable', () => {
    expect(toViewerAccess(data({ restrictedFields: { 'f-bottom': { canRead: null, canUpdate: false } } })).canReadField('u-listing', 'u-bottom')).toBe(true);
  });

  it('answers no access to a missing or malformed answer', () => {
    for (const bad of [null, undefined, {} as ViewerData, { currentUser: null, objects: { edges: [] } } as ViewerData]) {
      const viewer = toViewerAccess(bad);
      expect([viewer.canRead('u-listing'), viewer.canUpdate('u-listing'), viewer.canReadField('u-listing', 'u-asking'), viewer.canUpdateField('u-listing', 'u-asking')]).toEqual([
        false,
        false,
        false,
        false,
      ]);
    }
  });

  // #114: a seat reads visitApprovedAt but only Mohamed (no restriction) writes it.
  it('locks a field restricted for update, hidden or malformed, and leaves the rest writable', () => {
    const editor = (restrictedFields: unknown) => toViewerAccess(data({ update: true, restrictedFields }));

    expect(editor({}).canUpdateField('u-listing', 'u-bottom')).toBe(true);
    expect(editor({ 'f-bottom': { canRead: null, canUpdate: false } }).canUpdateField('u-listing', 'u-bottom')).toBe(false);
    expect(editor({ 'f-bottom': { canRead: null, canUpdate: false } }).canUpdateField('u-listing', 'u-asking')).toBe(true);
    expect(editor({ 'f-bottom': { canRead: false, canUpdate: null } }).canUpdateField('u-listing', 'u-bottom')).toBe(false);
    expect(editor({ 'f-bottom': null }).canUpdateField('u-listing', 'u-bottom')).toBe(false);
    expect(editor({ 'f-bottom': { canUpdate: 'no' } }).canUpdateField('u-listing', 'u-bottom')).toBe(false);
    // A rule on a field it cannot map, or restrictions that are not an object: nothing on the object is writable.
    expect(editor({ 'f-unknown': { canUpdate: false } }).canUpdateField('u-listing', 'u-asking')).toBe(false);
    expect(editor('odd').canUpdateField('u-listing', 'u-asking')).toBe(false);
    // No update on the object: no field is writable.
    expect(toViewerAccess(data({ update: false, restrictedFields: {} })).canUpdateField('u-listing', 'u-asking')).toBe(false);
  });
});

describe('readViewerAccess', () => {
  it('asks nothing for a token with no caller (a cron run, an API key) and answers no access', async () => {
    const metadata = vi.fn();

    expect(await readViewerAccess({ metadata } as never, token({ sub: 'app', workspaceId: 'w' }))).toBe(NO_ACCESS);
    expect(await readViewerAccess({ metadata } as never, undefined)).toBe(NO_ACCESS);
    expect(await readViewerAccess({ metadata } as never, 'not-a-jwt')).toBe(NO_ACCESS);
    expect(metadata).not.toHaveBeenCalled();
  });

  it('answers no access when the lookup fails', async () => {
    const metadata = vi.fn(async () => {
      throw new Error('GraphQL metadata 403');
    });

    expect(await readViewerAccess({ metadata } as never, token({ userWorkspaceId: 'uw' }))).toBe(NO_ACCESS);
  });

  it('reads the caller\'s rights with the route\'s own token', async () => {
    const metadata = vi.fn(async () => data());
    const viewer = await readViewerAccess({ metadata } as never, token({ userId: 'u', userWorkspaceId: 'uw' }));

    expect(viewer.canRead('u-listing')).toBe(true);
    expect(metadata.mock.calls[0]).toEqual([expect.stringContaining('permissionFlags objectsPermissions')]);
  });

  it('finds the caller in the token', () => {
    expect(userWorkspaceIdOfToken(token({ userWorkspaceId: 'uw' }))).toBe('uw');
    expect(userWorkspaceIdOfToken(token({ userWorkspaceId: '' }))).toBeNull();
  });
});

// The queue as a salesperson would get it: he reads listings and people but neither deals nor the bottom price.
describe('the decisions gate', () => {
  const NOW = new Date('2026-12-10T12:00:00Z');
  const item = (recordId: string, amount: number, over: Partial<DecisionItem> = {}): DecisionItem => ({
    recordId,
    version: 'v1',
    line: recordId,
    detail: null,
    money: { amount, currency: 'EGP' },
    dueAt: null,
    open: { subject: 'listing', id: recordId },
    ...over,
  });
  const approve = vi.fn(async () => true);
  const spec = (objects: string[], items: DecisionItem[], money = [{ object: 'listing', field: 'askingPrice' }], fields: DecisionSpec['access']['fields'] = []): DecisionSpec => ({
    label: 'نوع',
    urgency: 1,
    access: { objects, fields, money },
    read: async () => items,
    approve: { label: 'تمام', run: approve },
  });
  const module = defineModule({
    id: 'm',
    label: 'قسم',
    pulse: 'shown',
    events: {},
    commands: {},
    reactions: {},
    decisions: {
      'listing.open': spec(['listing'], [item('l1', 100), item('s1', 900, { objects: ['sighting'] })]),
      'listing.floor': spec(['listing'], [item('l2', 50)], [{ object: 'listing', field: 'bottomPrice' }]),
      'listing.fee': spec(['listing'], [item('l3', 10)], [], [{ object: 'listing', field: 'bottomPrice' }]),
      'deal.money': spec(['deal'], [item('d1', 5000)]),
    },
    jobs: {},
    health: { jobs: {} },
    switches: {},
    writes: [],
  });
  const salesperson: ViewerAccess = {
    canRead: (object) => object === 'listing',
    canUpdate: () => false,
    canReadField: (object, field) => object === 'listing' && field !== 'bottomPrice',
    canUpdateField: () => false,
  };
  const api = { readWhereIn: vi.fn(async () => []), createMany: vi.fn(async () => 1) } as never;

  it('drops what he cannot read, including a type whose money field he cannot read', async () => {
    const queue = await readQueue(api, [module], salesperson, NOW);

    expect(queue.items.map((entry) => [entry.key, entry.money.amount])).toEqual([['m.listing.open.l1', 100]]);
    expect(queue.total).toBe(1);
  });

  it('leaves out a type whose read his role refuses, and still fails on any other error', async () => {
    const refused = (message: string) =>
      defineModule({ ...module, decisions: { 'listing.open': { ...spec(['listing'], []), read: async () => { throw new Error(message); } } } });

    expect(await readQueue(api, [refused('GraphQL: PERMISSION_DENIED')], salesperson, NOW)).toEqual({ items: [], total: 0 });
    await expect(readQueue(api, [refused('network down')], salesperson, NOW)).rejects.toThrow('network down');
  });

  it('gives nobody anything when the role could not be read', async () => {
    expect(await readQueue(api, [module], NO_ACCESS, NOW)).toEqual({ items: [], total: 0 });
  });

  it('answers a hidden item as unknown and refuses an approve without update', async () => {
    expect(await act(api, [module], salesperson, 'm.deal.money.d1', { action: 'approve', version: 'v1' }, NOW)).toEqual({ ok: false, reason: 'القرار ده مش معروف' });
    expect(await act(api, [module], salesperson, 'm.listing.open.s1', { action: 'skip', version: 'v1' }, NOW)).toEqual({ ok: false, reason: 'القرار ده مش معروف' });
    expect(await act(api, [module], salesperson, 'm.listing.open.l1', { action: 'approve', version: 'v1' }, NOW)).toMatchObject({ ok: false });
    expect(approve).not.toHaveBeenCalled();
  });

  // #114: a seat that edits listings still cannot approve a type whose approve writes a field locked for it.
  it('refuses an approve that writes a field locked for the caller, server side', async () => {
    const run = vi.fn(async () => true);
    const locked = defineModule({
      ...module,
      decisions: { 'visit.approve': { ...spec(['listing'], [item('l9', 0)]), approve: { label: 'تمام', run, fields: [{ object: 'listing', field: 'visitApprovedAt' }] } } },
    });
    const editor: ViewerAccess = { ...salesperson, canUpdate: (object) => object === 'listing', canUpdateField: (_object, field) => field !== 'visitApprovedAt' };
    const admin: ViewerAccess = { ...editor, canUpdateField: () => true };

    expect(await act(api, [locked], editor, 'm.visit.approve.l9', { action: 'approve', version: 'v1' }, NOW)).toEqual({ ok: false, reason: 'مش مسموحلك توافق على القرار ده' });
    expect(run).not.toHaveBeenCalled();
    expect(await act(api, [locked], admin, 'm.visit.approve.l9', { action: 'approve', version: 'v1' }, NOW)).toEqual({ ok: true });
    expect(run).toHaveBeenCalledOnce();
  });

  // #114: a skip or snooze hides the item from everyone, so a seat that may not approve it may not hide it from
  // Mohamed either; and his row shows no approve button to a seat.
  it('lets only who may approve a locked type skip, snooze or see its approve button', async () => {
    const locked = defineModule({
      ...module,
      decisions: { 'visit.approve': { ...spec(['listing'], [item('l9', 0)]), approve: { label: 'تمام', run: vi.fn(async () => true), fields: [{ object: 'listing', field: 'visitApprovedAt' }] } } },
    });
    const editor: ViewerAccess = {
      ...salesperson,
      canUpdate: (object) => object === 'listing' || object === DECISION_MARK.object,
      canUpdateField: (_object, field) => field !== 'visitApprovedAt',
    };
    const admin: ViewerAccess = { ...editor, canUpdateField: () => true };
    const refused = { ok: false, reason: 'مش مسموحلك تأجل أو تتخطى القرار ده' };
    const later = new Date(NOW.getTime() + 3_600_000).toISOString();

    expect(await act(api, [locked], editor, 'm.visit.approve.l9', { action: 'skip', version: 'v1' }, NOW)).toEqual(refused);
    expect(await act(api, [locked], editor, 'm.visit.approve.l9', { action: 'snooze', version: 'v1', until: later }, NOW)).toEqual(refused);
    expect(await act(api, [locked], admin, 'm.visit.approve.l9', { action: 'skip', version: 'v1' }, NOW)).toEqual({ ok: true });

    expect((await readQueue(api, [locked], editor, NOW)).items.map((entry) => entry.approveLabel)).toEqual([null]);
    expect((await readQueue(api, [locked], admin, NOW)).items.map((entry) => entry.approveLabel)).toEqual(['تمام']);
  });

  it('lets only a seat that edits the marks skip or snooze, since a mark hides the item from everyone', async () => {
    expect(await act(api, [module], salesperson, 'm.listing.open.l1', { action: 'skip', version: 'v1' }, NOW)).toMatchObject({ ok: false });
    const markEditor: ViewerAccess = { ...salesperson, canUpdate: (object) => object === DECISION_MARK.object };
    expect(await act(api, [module], markEditor, 'm.listing.open.l1', { action: 'skip', version: 'v1' }, NOW)).toEqual({ ok: true });
  });
});
