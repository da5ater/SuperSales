import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { MARKETING_CAMPAIGN } from 'src/ids';
import route from 'src/logic-functions/marketing-campaigns.logic-function';
import { type Campaign, type CampaignReply, STAGES } from 'src/marketing/contract';
import { NO_ACCESS } from 'src/roles/viewer';

const api = vi.hoisted(() => ({
  readAll: vi.fn(), readWhereIn: vi.fn(), createMany: vi.fn(), updateByValue: vi.fn(), access: vi.fn(),
}));
vi.mock('src/jobs/api', async (original) => ({
  ...await original<typeof import('src/jobs/api')>(),
  createApi: () => api,
}));
vi.mock('src/roles/viewer', async (original) => ({
  ...await original<typeof import('src/roles/viewer')>(),
  readViewerAccess: api.access,
}));

const request = (body: unknown) =>
  route.config.handler({ body } as Parameters<typeof route.config.handler>[0]) as Promise<CampaignReply>;
const listing = { id: 'a87153ea-4e1f-4e55-8c5b-2e0dceda7a55', name: 'بيع شقة وسط البلد', propertyId: 'flat' };
const member = { id: '3a94dc62-f895-4ec7-8d2c-30e5439d1145', name: { firstName: 'محمد', lastName: 'أمين' } };
const otherId = '2182e546-04f3-4dff-b963-14d52c8ae406';
const create = {
  action: 'create', id: '448aab7a-5444-4b69-969f-8eec7f0e5c5d', listingId: listing.id,
  assigneeId: member.id, dueDate: '2026-12-15', blocker: '',
};
const updatedAt = '2026-12-14T22:30:00.000Z';
const update = { ...create, action: 'update', stage: 'EDIT', revision: 1, updatedAt, blocker: 'مستنيين المفتاح' };
const cards = new Map<string, Campaign>();
const viewer = { canRead: () => true, canReadField: () => true, canUpdateField: () => true };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T22:30:00Z'));
  vi.resetAllMocks();
  cards.clear();
  api.access.mockResolvedValue(viewer);
  api.readAll.mockImplementation(async (plural: string, _fields: string, filter: string) => {
    if (plural === 'listings' && filter.includes('status: { eq: AVAILABLE }')) return [listing];
    if (plural === 'workspaceMembers') return [member];
    if (plural === 'marketingCampaigns') return [...cards.values()].filter(({ id }) => filter.includes(id));
    throw Error(plural);
  });
  api.readWhereIn.mockImplementation(async (plural: string, _fields: string, field: string, ids: string[], extra: string) => {
    if (field !== 'listingId') throw Error(field);
    if (plural === 'marketingCampaigns') return [...cards.values()].filter((card) => ids.includes(card.listingId));
    if (plural === 'medias' && extra.includes('eq: PUBLIC') && extra.includes('eq: PHOTO')) {
      return [{ listingId: listing.id, thumbnail: [{ url: '/flat.webp' }] }];
    }
    throw Error(plural);
  });
  api.createMany.mockImplementation(async (_type: string, _plural: string, [row]: Campaign[]) => {
    cards.set(row.id, { ...row, updatedAt });
    return 1;
  });
  api.updateByValue.mockImplementation(async (
    _type: string, _plural: string, [change]: { id: string; value: Campaign }[], data: (value: Campaign) => Partial<Campaign>, guard: string,
  ) => {
    const current = cards.get(change.id);
    if (!current || !guard.includes(`revision: { eq: ${current.revision} }`) ||
      !guard.includes(`updatedAt: { gte: "${current.updatedAt}" }`)) return 0;
    cards.set(change.id, { ...current, ...data(change.value) });
    return 1;
  });
});

afterEach(() => vi.useRealTimers());

it('recovers a lost create reply, resumes the same card and allows a second shoot for the listing', async () => {
  api.createMany.mockImplementationOnce(async (_type: string, _plural: string, [row]: Campaign[]) => {
    cards.set(row.id, { ...row, updatedAt });
    throw Error('lost response');
  });
  const result = await request(create);
  expect(result).toMatchObject({ ok: true, board: {
    today: '2026-12-15',
    listings: [{ ...listing, thumbnail: '/flat.webp' }],
    members: [{ id: member.id, name: 'محمد أمين' }],
    campaigns: [{ id: create.id, name: listing.name, stage: 'PLAN', revision: 1, updatedAt, blocker: '' }],
  } });
  expect(await request(create)).toEqual(result);
  expect(await request({ ...create, blocker: 'تغيير' })).toEqual({ ok: false, reason: 'conflict' });
  expect(await request({ ...create, id: otherId })).toMatchObject({ ok: true, board: {
    campaigns: [{ id: create.id }, { id: otherId }],
  } });
});

it('moves only the campaign, preserves newer changes on retry and rejects a stale edit', async () => {
  await request(create);
  for (const [index, stage] of STAGES.slice(1).entries()) {
    expect(await request({ ...update, stage, revision: index + 1 })).toMatchObject({
      ok: true, board: { campaigns: [{ stage, revision: index + 2, blocker: update.blocker }] },
    });
  }
  expect(await request(update)).toEqual({ ok: false, reason: 'conflict' });
  expect(await request(create)).toMatchObject({ ok: true, board: { campaigns: [{ stage: 'FOLLOW_UP', revision: 5 }] } });
  expect(api.createMany.mock.calls.map(([, plural]) => plural)).toEqual(['MarketingCampaigns']);
  expect(api.updateByValue.mock.calls.map(([, plural]) => plural)).toEqual(Array(4).fill('MarketingCampaigns'));
});

it('preserves a native Twenty edit that did not increment the revision', async () => {
  await request(create);
  const nativeEdit = { ...cards.get(create.id)!, blocker: 'محتاجين تصريح', updatedAt: '2026-12-14T22:31:00.000Z' };
  cards.set(create.id, nativeEdit);

  expect(await request(update)).toEqual({ ok: false, reason: 'conflict' });
  expect(cards.get(create.id)).toEqual(nativeEdit);
  expect(api.updateByValue).toHaveBeenCalledOnce();
  expect(await request({ ...update, updatedAt: nativeEdit.updatedAt })).toMatchObject({ ok: true });
});

it('rejects a draft opened for a different listing even if the version matches', async () => {
  await request(create);
  expect(await request({ ...update, listingId: otherId })).toEqual({ ok: false, reason: 'conflict' });
  expect(api.updateByValue).not.toHaveBeenCalled();
});

it('reports a conflict when another edit wins between the read and the write', async () => {
  await request(create);
  api.updateByValue.mockResolvedValueOnce(0);
  expect(await request(update)).toEqual({ ok: false, reason: 'conflict' });
  const guard = api.updateByValue.mock.calls[0][4];
  expect(guard).toContain('revision: { eq: 1 }');
  expect(guard).toContain(`listingId: { eq: "${listing.id}" }`);
  expect(guard).toContain('updatedAt: { gte: "2026-12-14T22:30:00.000Z" }');
  expect(guard).toContain('updatedAt: { lt: "2026-12-14T22:30:00.001Z" }');
});

it('does not report a successful create without a live matching card', async () => {
  api.createMany.mockRejectedValueOnce(Error('unreachable'));
  expect(await request(create)).toEqual({ ok: false, reason: 'failed' });
});

it('keeps a partially filled Twenty card editable on the active listing', async () => {
  api.readWhereIn.mockResolvedValueOnce([{
    id: create.id, listingId: listing.id, stage: 'PLAN', revision: 1, updatedAt,
    name: null, dueDate: null, assigneeId: null, blocker: null,
  }]);
  expect(await request({ action: 'list' })).toMatchObject({ ok: true, board: {
    campaigns: [{ id: create.id, name: listing.name, dueDate: '', assigneeId: '', blocker: '' }],
  } });
});

it('denies a hidden timestamp when the logic bundle stubs default field IDs', async () => {
  vi.resetModules();
  vi.doMock('twenty-sdk/define', async (original) => ({
    ...await original<typeof import('twenty-sdk/define')>(),
    generateDefaultFieldUniversalIdentifier: () => new Proxy(() => undefined, {}),
  }));
  try {
    const { default: bundled } = await import('src/logic-functions/marketing-campaigns.logic-function');
    api.access.mockResolvedValueOnce({ ...viewer, canReadField: (_: string, id: string) => id !== MARKETING_CAMPAIGN.field.updatedAt });
    const event = { body: { action: 'list' } } as Parameters<typeof bundled.config.handler>[0];
    expect(await bundled.config.handler(event)).toEqual({ ok: false, reason: 'forbidden' });
    expect(api.readAll).not.toHaveBeenCalled();
  } finally {
    vi.doUnmock('twenty-sdk/define');
    vi.resetModules();
  }
});

it('denies read and write before fetching records when the seat cannot edit every campaign field', async () => {
  api.access.mockResolvedValueOnce(NO_ACCESS);
  expect(await request({ action: 'list' })).toEqual({ ok: false, reason: 'forbidden' });
  api.access.mockResolvedValueOnce({ ...viewer, canUpdateField: (_: string, id: string) => id !== MARKETING_CAMPAIGN.field.stage });
  expect(await request(create)).toEqual({ ok: false, reason: 'forbidden' });
  api.access.mockResolvedValueOnce({ ...viewer, canReadField: (_: string, id: string) => id !== MARKETING_CAMPAIGN.field.updatedAt });
  expect(await request(update)).toEqual({ ok: false, reason: 'forbidden' });
  expect(api.readAll).not.toHaveBeenCalled();
  expect(api.createMany).not.toHaveBeenCalled();
});

it('rejects malformed draft versions before reading campaigns', async () => {
  for (const fields of [{ listingId: undefined }, { listingId: 'bad' }, { updatedAt: undefined }, { updatedAt: null },
    { updatedAt: '2026-12-14' }, { updatedAt: '2026-02-29T00:00:00.000Z' }]) {
    expect(await request({ ...update, ...fields })).toEqual({ ok: false, reason: 'invalid' });
  }
  expect(api.readAll).not.toHaveBeenCalled();
});

it('refuses foreign members, inactive listings, unknown stages and invalid dates', async () => {
  for (const body of [null, { action: 'publish' }, { ...create, assigneeId: otherId }, { ...create, dueDate: '2026-02-29' },
    { ...create, id: 'bad' }, { ...update, stage: 'PUBLISHED' }, { ...update, revision: 1.5 }]) {
    expect(await request(body)).toEqual({ ok: false, reason: 'invalid' });
  }
  expect(await request({ ...create, listingId: otherId })).toEqual({ ok: false, reason: 'unavailable' });
  expect(api.createMany).not.toHaveBeenCalled();
  expect(api.updateByValue).not.toHaveBeenCalled();
});
