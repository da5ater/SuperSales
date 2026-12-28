import { beforeEach, expect, it, vi } from 'vitest';

import { SHOOT_DECISION, uid, VIEWING } from 'src/ids';
import { createApi, egpMoney } from 'src/jobs/api';
import { campaigns } from 'src/marketing/campaigns';
import { results } from 'src/marketing/results';
import type { Launch, ShootReply, ShootRequest } from 'src/marketing/shoot-contract';
import { readShootInputs } from 'src/marketing/shoot-inputs';
import { shoots } from 'src/marketing/shoots';

vi.mock('src/marketing/shoot-inputs', () => ({ readShootInputs: vi.fn() }));
vi.mock('src/marketing/campaigns', async (original) => ({
  ...await original<typeof import('src/marketing/campaigns')>(), campaigns: vi.fn(),
}));
vi.mock('src/marketing/results', async (original) => ({
  ...await original<typeof import('src/marketing/results')>(), results: vi.fn(),
}));

const viewer = { canSoftDelete: () => true, canRead: () => true, canReadField: () => true, canUpdate: () => true, canUpdateField: () => true };
const now = new Date('2026-12-03T10:00:00Z');
const listingId = uid('flat');
const candidate = {
  listingId, name: 'Flat', price: 1800000, available: true, updatedAt: now.toISOString(), demand: 3,
  questions: null, priceQuestions: null, ageDays: 1, results: null, campaignId: null,
};
const goal = { gap: 60000, mode: 'cash', marketing: 60000, shoots: 3 } as const;
const ok = (reply: ShootReply) => {
  if (!reply.ok) throw Error(reply.reason);
  return reply;
};
beforeEach(() => vi.resetAllMocks());

const setup = async () => {
  const api = createApi();
  const rows: Record<string, unknown>[] = [];
  const cards = new Set<string>();
  const trash = new Set<string>();
  vi.mocked(readShootInputs).mockResolvedValue({ goal, candidates: [candidate] });
  api.readAll = async <T>() => structuredClone(rows) as T[];
  api.readWhereIn = async <T>(table: string, _fields: string, _key: string, _values: readonly string[], extra?: string) => (table === 'workspaceMembers' ? [{ id: uid('owner') }]
    : table === 'marketingCampaigns' ? [...cards, ...(extra ? trash : [])].map((id) => ({ id, listingId }))
    : [{ status: 'AVAILABLE', askingPrice: egpMoney(candidate.price) }]) as T[];
  api.createMany = async (_, __, data) => rows.push(...data);
  api.updateByValue = async (_, __, changes, serialize, guard) => {
    if (!guard?.includes(JSON.stringify(rows[0].version))) return 0;
    Object.assign(rows[0], serialize(changes[0].value));
    return 1;
  };
  vi.mocked(campaigns).mockImplementation(async (_, __, request) => {
    if (request?.action !== 'create') throw Error('unexpected action');
    cards.add(request.id);
    return { ok: true, board: { listings: [], campaigns: [], members: [], today: '2026-12-03' } };
  });
  const run = (request: ShootRequest) => shoots(api, viewer, request, now);
  const { id } = ok(await run({ action: 'suggest' })).board.proposals[0];
  const launch: Launch = {
    action: 'accept', reason: 'Question', hook: 'Price?', method: 'reuse', id, assigneeId: uid('owner'),
    test: { startsOn: '2026-12-03', endsOn: '2026-12-15', minimum: 500, audience: 'Local',
      channel: 'FACEBOOK_PAGE', account: 'Test', format: 'REEL' },
  };
  return { run, api, rows, cards, trash, launch };
};

it('refuses stale and unavailable choices and keeps dismissal task-free', async () => {
  const { run, launch, rows } = await setup();
  for (const candidates of [[], [{ ...candidate, price: 1900000 }]]) {
    vi.mocked(readShootInputs).mockResolvedValueOnce({ goal, candidates });
    expect(await run(launch)).toEqual({ ok: false, reason: 'conflict' });
    vi.mocked(readShootInputs).mockResolvedValueOnce({ goal, candidates });
    expect(await run({ ...launch, expected: { listingId, price: candidate.price } })).toEqual({
      ok: false, reason: 'conflict', stale: candidates.length ? 'price' : 'unavailable',
    });
  }
  expect(rows).toHaveLength(0);
  expect(ok(await run({ action: 'dismiss', id: launch.id, reason: 'Wait' })).board.proposals).toEqual([]);
  expect((await run(launch)).ok).toBe(false);
  expect(campaigns).not.toHaveBeenCalled();
});

it('recovers an interrupted accept without creating two drafts', async () => {
  const { run, launch, rows, cards } = await setup();
  vi.mocked(campaigns).mockResolvedValueOnce({ ok: false, reason: 'failed' });
  expect((await run(launch)).ok).toBe(false);
  const { board } = ok(await run({ action: 'suggest' }));
  expect(board.experiments).toEqual([]);
  expect(board.pending).toHaveLength(1);
  ok(await run(board.pending[0]));
  ok(await run(launch));
  expect(rows).toHaveLength(1);
  expect(cards.size).toBe(1);
  expect((await run({ ...launch, hook: 'Different' })).ok).toBe(false);
});

it('blocks denied reads of stored history and stale replay decisions', async () => {
  const { api, run, launch } = await setup();
  ok(await run(launch));
  for (const denied of [SHOOT_DECISION.field.version, VIEWING.field.buyer]) {
    expect(await shoots(api, { ...viewer, canReadField: (_, field) => field !== denied }, { action: 'suggest' }, now))
      .toEqual({ ok: false, reason: 'forbidden' });
  }
  const report = { ...launch.test, listingId, updatedAt: now.toISOString(), revision: 1, immature: true, unknown: 0, cuts: [] };
  vi.mocked(results).mockResolvedValue({ ok: true, results: report });
  const request = { id: launch.id, revision: 0 };
  const { reviewed } = ok(await run({ ...request, action: 'replay' }));
  const record = { ...request, reviewed, action: 'record', next: 'Wait' } as const;
  report.revision++;
  expect((await run(record)).ok).toBe(false);
  report.revision--;
  expect(ok(await run(record)).board.experiments[0].history[0].outcome.verdict).toBe('inconclusive');
  expect((await run(record)).ok).toBe(false);
});

it('allows an interrupted reservation to be rescheduled the next day', async () => {
  const { run, api, launch, cards } = await setup();
  vi.mocked(campaigns).mockResolvedValueOnce({ ok: false, reason: 'failed' });
  expect((await run(launch)).ok).toBe(false);
  const tomorrow = new Date('2026-12-04T12:00:00Z');
  const { board } = ok(await shoots(api, viewer, { action: 'suggest' }, tomorrow));
  expect(board.pending).toEqual([]);
  expect(board.proposals[0].id).toBe(launch.id);
  ok(await shoots(api, viewer, { ...launch, test: { ...launch.test, startsOn: '2026-12-04' } }, tomorrow));
  expect(cards.size).toBe(1);
});

it('never overwrites a trashed experiment or its history with a new decision', async () => {
  const { api, run, cards, rows, trash, launch } = await setup();
  const experiment = ok(await run(launch)).board.experiments[0];
  cards.clear();
  trash.add(experiment.cardId);
  const tomorrow = new Date('2026-12-04T12:00:00Z');
  const dismiss = { action: 'dismiss', reason: 'Not now', id: launch.id } as const;
  expect((await shoots(api, viewer, dismiss, tomorrow)).ok).toBe(false);
  expect((await shoots(api, { ...viewer, canSoftDelete: () => false }, dismiss, tomorrow)).ok).toBe(false);
  trash.clear();
  rows[0].version = JSON.stringify({ ...experiment, history: [{ next: 'Collect' }] });
  expect((await shoots(api, viewer, dismiss, tomorrow)).ok).toBe(false);
  expect(rows[0].version).toContain('Collect');
});
