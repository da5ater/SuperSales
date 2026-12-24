import { describe, expect, it, vi } from 'vitest';

import { type Api, type DecisionItem, defineModule } from 'src/command-center/contract';
import { act, readQueue } from 'src/decisions/io';
import { uid } from 'src/ids';
import { type ViewerAccess } from 'src/roles/viewer';

const ALL: ViewerAccess = { canRead: () => true, canUpdate: () => true, canReadField: () => true, canUpdateField: () => true };

const NOW = new Date('2026-12-10T12:00:00Z');
const item: DecisionItem = {
  recordId: 'r1',
  version: 'v1',
  line: 'x',
  detail: null,
  money: { amount: null, currency: null },
  dueAt: null,
  open: { subject: 'person', id: 'r1' },
};

const fake = (approve: boolean | string = true) => {
  const module = defineModule({
    id: 'fake',
    pulse: 'shown',
    label: 'قسم',
    events: {},
    commands: {},
    reactions: {},
    decisions: { 'thing.open': { label: 'شيء', urgency: 1, access: { objects: ['thing'], fields: [], money: [] }, read: async () => [item], approve: { label: 'تمام', run: vi.fn(async () => approve) } } },
    health: { jobs: {} },
    switches: {},
    jobs: {},
    writes: [],
  });
  const created: unknown[] = [];
  const updated: unknown[] = [];
  const api = {
    createMany: vi.fn(async (_s: string, _p: string, rows: unknown[]) => {
      created.push(...rows);
      return rows.length;
    }),
    updateByValueIds: vi.fn(async (_s: string, _p: string, changes: { id: string; value: unknown }[]) => {
      updated.push(...changes);
      return changes.map((c) => c.id);
    }),
    readWhereIn: vi.fn(async () => []),
    gql: vi.fn(async () => ({})),
  } as unknown as Api;
  return { module, api, created, updated };
};

describe('act', () => {
  it('answers ok:false for a key nobody knows and for an item no longer open', async () => {
    const { module, api } = fake();

    expect(await act(api, [module], ALL, 'fake.nothing.r1', { action: 'skip', version: 'v1' }, NOW)).toMatchObject({ ok: false });
    expect(await act(api, [module], ALL, 'fake.thing.open.gone', { action: 'skip', version: 'v1' }, NOW)).toMatchObject({ ok: false });
    expect(await act(fake(false).api, [fake(false).module], ALL, 'fake.thing.open.r1', { action: 'approve', version: 'v1' }, NOW)).toMatchObject({ ok: false });
  });

  it('answers an approve that cannot go ahead yet with its reason', async () => {
    const { module, api } = fake('الصفحة مش متوصلة');

    expect(await act(api, [module], ALL, 'fake.thing.open.r1', { action: 'approve', version: 'v1' }, NOW)).toEqual({ ok: false, reason: 'الصفحة مش متوصلة' });
  });

  it('writes a skip with the version it saw, under an id from the key', async () => {
    const { module, api, created } = fake();

    expect(await act(api, [module], ALL, 'fake.thing.open.r1', { action: 'skip', version: 'v1' }, NOW)).toEqual({ ok: true });
    expect(created).toEqual([{ id: uid('decisionMark.fake.thing.open.r1'), name: 'fake.thing.open.r1', action: 'SKIPPED', until: null, version: 'v1' }]);
  });

  it('updates the row of an earlier answer instead of failing on its id', async () => {
    const { module, api, updated } = fake();
    vi.mocked(api.createMany).mockRejectedValueOnce(new Error('A duplicate entry was detected'));

    expect(await act(api, [module], ALL, 'fake.thing.open.r1', { action: 'snooze', until: '2026-12-11T09:00:00.000Z', version: 'v1' }, NOW)).toEqual({ ok: true });
    expect(updated).toEqual([{ id: uid('decisionMark.fake.thing.open.r1'), value: { action: 'SNOOZED', until: '2026-12-11T09:00:00.000Z', version: 'v1' } }]);
  });

  it('refuses an answer to an item that changed since the person saw it, and writes nothing', async () => {
    const { module, api, created, updated } = fake();
    const future = '2026-12-11T09:00:00.000Z';

    for (const answer of [{ action: 'approve' }, { action: 'skip' }, { action: 'snooze', until: future }] as const) {
      expect(await act(api, [module], ALL, 'fake.thing.open.r1', { ...answer, version: 'old' }, NOW)).toEqual({ ok: false, reason: 'القرار اتغير، اتحدث' });
    }
    expect(created).toEqual([]);
    expect(updated).toEqual([]);
    expect(vi.mocked(module.decisions['thing.open'].approve!.run)).not.toHaveBeenCalled();
  });

  it('restores a mark the person deleted before updating it, and says so when nothing was written', async () => {
    const { module, api, updated } = fake();
    vi.mocked(api.createMany).mockRejectedValue(new Error('A duplicate entry was detected'));

    expect(await act(api, [module], ALL, 'fake.thing.open.r1', { action: 'skip', version: 'v1' }, NOW)).toEqual({ ok: true });
    const id = uid('decisionMark.fake.thing.open.r1');
    expect(vi.mocked(api.gql).mock.calls[0]).toEqual([expect.stringContaining('restoreDecisionMarks'), { id }]);
    expect(vi.mocked(api.gql).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(api.updateByValueIds).mock.invocationCallOrder[0]);
    expect(updated).toHaveLength(1);

    vi.mocked(api.updateByValueIds).mockResolvedValueOnce([]);
    expect(await act(api, [module], ALL, 'fake.thing.open.r1', { action: 'skip', version: 'v1' }, NOW)).toMatchObject({ ok: false });
  });

  it('refuses a snooze that is not in the future', async () => {
    const { module, api, created } = fake();

    expect(await act(api, [module], ALL, 'fake.thing.open.r1', { action: 'snooze', until: '2026-12-10T11:00:00.000Z', version: 'v1' }, NOW)).toMatchObject({ ok: false });
    expect(await act(api, [module], ALL, 'fake.thing.open.r1', { action: 'snooze', until: 'not a date', version: 'v1' }, NOW)).toMatchObject({ ok: false });
    expect(created).toEqual([]);
  });

  it('approves through the module and writes no mark', async () => {
    const { module, api, created } = fake();

    expect(await act(api, [module], ALL, 'fake.thing.open.r1', { action: 'approve', version: 'v1' }, NOW)).toEqual({ ok: true });
    expect(created).toEqual([]);
  });
});

describe('readQueue', () => {
  it('reads every module and hides what its marks hide', async () => {
    const { module, api } = fake();
    vi.mocked(api.readWhereIn).mockResolvedValueOnce([{ name: 'fake.thing.open.r1', action: 'SKIPPED', until: null, version: 'v1' }] as never);

    expect(await readQueue(api, [module], ALL, NOW)).toEqual({ items: [], total: 0 });
  });
});

describe('readQueue limit', () => {
  it('returns every item when asked for more than the top 50', async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...item, recordId: `r${i}`, open: { subject: 'person' as const, id: `r${i}` } }));
    const { module, api } = fake();
    const wide = defineModule({ ...module, decisions: { 'thing.open': { ...module.decisions['thing.open'], read: async () => many } } });

    expect((await readQueue(api, [wide], ALL, NOW)).items).toHaveLength(50);
    expect(await readQueue(api, [wide], ALL, NOW, 1000)).toMatchObject({ total: 60, items: expect.arrayContaining([expect.anything()]) });
    expect((await readQueue(api, [wide], ALL, NOW, 1000)).items).toHaveLength(60);
  });
});

describe('a type with no approve', () => {
  it('answers ok:false to an approve and still takes a skip', async () => {
    const { module, api, created } = fake();
    const noApprove = defineModule({ ...module, decisions: { 'thing.open': { ...module.decisions['thing.open'], approve: null } } });

    expect(await act(api, [noApprove], ALL, 'fake.thing.open.r1', { action: 'approve', version: 'v1' }, NOW)).toMatchObject({ ok: false });
    expect(await act(api, [noApprove], ALL, 'fake.thing.open.r1', { action: 'skip', version: 'v1' }, NOW)).toEqual({ ok: true });
    expect(created).toHaveLength(1);
  });
});

describe('shared reminders', () => {
  const key = 'crm.followUp.due.r1';
  const setup = () => {
    const { api, module, created, updated } = fake();
    const spec = module.decisions['thing.open'];
    const crm = defineModule({ ...module, id: 'crm', decisions: { 'followUp.due': spec } });
    return { api, created, updated, spec, crm };
  };

  it('requires a reason and keeps a correction on the mark without logging contact', async () => {
    const { api, created, spec, crm } = setup();
    expect((await act(api, [crm], ALL, key, { action: 'snooze', version: 'v1', until: '2027-01-01' }, NOW)).ok).toBe(false);
    expect(created).toHaveLength(0);
    expect((await act(api, [crm], ALL, key, { action: 'correct', version: 'v1' }, NOW)).ok).toBe(true);
    expect(created).toMatchObject([{ name: key, action: 'SKIPPED', version: expect.stringContaining('من غير تسجيل مكالمة') }]);
    expect(spec.approve!.run).not.toHaveBeenCalled();
  });

  it('respects an active shared snooze when the operator can log contact but cannot write marks', async () => {
    const { api, crm, spec, created, updated } = setup();
    const viewer = { ...ALL, canUpdate: (object: string) => object === 'thing' };
    vi.mocked(api.readWhereIn).mockResolvedValueOnce([{ name: key, action: 'SNOOZED', until: '2026-12-11T12:00:00Z', version: 'v1' }] as never);
    expect((await act(api, [crm], viewer, key, { action: 'approve', version: 'v1' }, NOW)).ok).toBe(false);
    expect(spec.approve!.run).not.toHaveBeenCalled();
    expect([...created, ...updated]).toHaveLength(0);
    expect((await act(api, [crm], viewer, key, { action: 'approve', version: 'v1' }, NOW)).ok).toBe(true);
  });

  it('keeps a second snooze selectable for the event read without accepting another writer’s revision', async () => {
    const { api, crm } = setup();
    const prior = JSON.stringify({ source: 'before-reply', note: 'مستني رد العميل', at: NOW.toISOString() });
    const old = { name: key, version: prior, updatedAt: NOW.toISOString(), action: 'SNOOZED', until: '2026-12-11T12:00:00Z' };
    vi.mocked(api.readWhereIn).mockResolvedValue([old] as never);
    const answer = { action: 'snooze' as const, version: 'v1', until: '2026-12-12T12:00:00Z', reason: 'طلب وقت تاني' };
    await Promise.all([act(api, [crm], ALL, key, answer, NOW), act(api, [crm], ALL, key, answer, NOW)]);
    const writes = vi.mocked(api.updateByValueIds).mock.calls.map(([, , changes, , guard]) => ({
      guard, version: (changes[0].value as { version: string }).version,
    }));
    expect(writes).toHaveLength(2);
    expect(writes[0].version).not.toBe(writes[1].version);
    for (const write of writes) {
      expect(write.guard).toContain('updatedAt: { gte: "' + old.updatedAt + '" }');
      expect(write.guard).toContain('version: { eq: ' + JSON.stringify(prior) + ' }');
      expect(write.guard).toMatch(/^or: /);
      expect(write.guard).toContain('}, { version: { eq: ' + JSON.stringify(write.version) + ' } }');
      expect(write.guard).not.toContain(JSON.stringify(writes.find((other) => other !== write)!.version));
    }
  });

  it('refuses a competing create or stale update before the second person can log a call', async () => {
    const { api, spec, crm } = setup();
    vi.mocked(api.createMany).mockRejectedValueOnce(new Error('A duplicate entry was detected'));
    const approve = () => act(api, [crm], ALL, key, { action: 'approve', version: 'v1' }, NOW);
    expect((await approve()).ok).toBe(false);
    vi.mocked(api.readWhereIn).mockResolvedValueOnce([{ version: 'old', updatedAt: NOW.toISOString(), action: 'SKIPPED' }] as never);
    vi.mocked(api.updateByValueIds).mockResolvedValueOnce([]);
    expect((await approve()).ok).toBe(false);
    expect(vi.mocked(api.updateByValueIds).mock.calls[0][4]).toContain('version: { eq: "old" }');
    expect(spec.approve!.run).not.toHaveBeenCalled();
  });
});
