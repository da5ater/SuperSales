import { describe, expect, it, vi } from 'vitest';

import { defineModule, job } from 'src/command-center/contract';
import { readRunning, requestStop } from 'src/running/io';
import { ageText, canStop, cardState, isListed, orderCards, type RunRow, toCard } from 'src/running/now';

const NOW = Date.parse('2026-12-13T10:00:00Z');
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();
const ID = '11111111-2222-3333-4444-555555555555';

const crm = defineModule({
  id: 'crm',
  label: 'العملاء',
  pulse: 'shown',
  events: {},
  commands: {},
  decisions: {},
  reactions: {},
  health: { jobs: {} },
  switches: {},
  writes: [],
  jobs: {
    matchNightly: job('مطابقة كل العروض بالليل', { function: 'fn-match' }, { stop: true, heartbeatSeconds: 30 }),
    officeNightly: job('عروض المكاتب', { function: 'fn-office' }, { heartbeatSeconds: 30 }),
  },
});

const RUN = '00000000-0000-4000-8000-00000000000a';
const row = (over: Partial<RunRow> = {}): RunRow => ({
  id: ID,
  name: 'مطابقة كل العروض بالليل',
  module: 'crm',
  jobKey: 'crm.matchNightly',
  status: 'RUNNING',
  step: 'بطابق 300 من 1200',
  progress: 25,
  runId: RUN,
  startedAt: ago(120),
  heartbeatAt: ago(10),
  finishedAt: null,
  stopRequestedAt: null,
  stopRequestedBy: null,
  error: null,
  ...over,
});

describe('running now rules', () => {
  it('lists every running run, and failed or stopped ones for 10 minutes after they end', () => {
    expect(isListed(row(), NOW)).toBe(true);
    expect(isListed(row({ status: 'FAILED', finishedAt: ago(599) }), NOW)).toBe(true);
    expect(isListed(row({ status: 'STOPPED', finishedAt: ago(601) }), NOW)).toBe(false);
    expect(isListed(row({ status: 'DONE', finishedAt: ago(1) }), NOW)).toBe(false);
  });

  // A killed process never writes how its run ended: the row says RUNNING for good.
  it('keeps a run that stopped beating listed, red, for 10 minutes after its last beat', () => {
    const killed = row({ heartbeatAt: ago(599) });
    expect(isListed(killed, NOW)).toBe(true);
    expect(cardState(toCard(killed, crm.jobs.matchNightly), NOW)).toBe('dead');
    expect(isListed(row({ heartbeatAt: ago(601) }), NOW)).toBe(false);
  });

  it('turns a running card red once it has not beaten for twice its heartbeat', () => {
    const card = toCard(row(), crm.jobs.matchNightly);
    expect(cardState(card, NOW)).toBe('running');
    expect(cardState({ ...card, heartbeatAt: ago(60) }, NOW)).toBe('running');
    expect(cardState({ ...card, heartbeatAt: ago(61) }, NOW)).toBe('dead');
    expect(cardState({ ...card, stopRequestedAt: ago(2) }, NOW)).toBe('stopping');
    expect(cardState({ ...card, status: 'FAILED' }, NOW)).toBe('failed');
    expect(cardState({ ...card, status: 'STOPPED' }, NOW)).toBe('stopped');
  });

  it('offers أوقف only on a stoppable job, still beating and not asked yet', () => {
    expect(canStop(toCard(row(), crm.jobs.matchNightly), NOW)).toBe(true);
    expect(canStop(toCard(row({ stopRequestedAt: ago(1) }), crm.jobs.matchNightly), NOW)).toBe(false);
    expect(canStop(toCard(row({ jobKey: 'crm.officeNightly' }), crm.jobs.officeNightly), NOW)).toBe(false);
    expect(canStop(toCard(row({ heartbeatAt: ago(61) }), crm.jobs.matchNightly), NOW)).toBe(false);
  });

  it('never offers أوقف on a card it does not show as running', () => {
    for (const heartbeatAt of [ago(0), ago(59), ago(61), null]) {
      for (const status of ['RUNNING', 'FAILED', 'STOPPED'] as const) {
        for (const stopRequestedAt of [null, ago(1)]) {
          const card = toCard(row({ heartbeatAt, status, stopRequestedAt }), crm.jobs.matchNightly);
          expect(canStop(card, NOW), JSON.stringify({ heartbeatAt, status, stopRequestedAt })).toBe(cardState(card, NOW) === 'running');
        }
      }
    }
  });

  it('still shows a run of a job no module declares, under its own name', () => {
    expect(toCard(row({ jobKey: 'crm.gone', name: 'شغلانة قديمة' }), null)).toMatchObject({ label: 'شغلانة قديمة', stop: false, heartbeatSeconds: 60 });
  });

  it('puts running runs first, newest start on top, then the ended ones', () => {
    const cards = [
      toCard(row({ id: 'a', status: 'FAILED', finishedAt: ago(5) }), null),
      toCard(row({ id: 'b', startedAt: ago(300) }), null),
      toCard(row({ id: 'c', startedAt: ago(30) }), null),
    ];
    expect(orderCards(cards).map((card) => card.id)).toEqual(['c', 'b', 'a']);
  });

  it('says an age in seconds, then minutes, then hours', () => {
    expect([ageText(12), ageText(180), ageText(7300)]).toEqual(['12 ثانية', '3 دقيقة', '2 ساعة']);
  });
});

// One jobRun row, read and updated the way the routes reach it.
const fakeApi = (stored: RunRow | null) => {
  const updates: { query: string; data: unknown }[] = [];
  const api = {
    readAll: vi.fn(async () => (stored ? [stored] : [])),
    gql: vi.fn(async (query: string, variables: { data: unknown }) => {
      updates.push({ query, data: variables.data });
      return { updateJobRuns: stored && !stored.stopRequestedAt ? [{ id: ID }] : [] };
    }),
  };
  return { api: api as never, updates };
};

describe('running now routes', () => {
  it('returns the listed runs with their job', async () => {
    const { api } = fakeApi(row());
    const [card] = await readRunning(api, [crm], new Date(NOW));
    expect(card).toMatchObject({ id: ID, label: 'مطابقة كل العروض بالليل', stop: true, heartbeatSeconds: 30 });
  });

  it('asks only the run the person saw, and writes who asked', async () => {
    const { api, updates } = fakeApi(row());
    expect(await requestStop(api, [crm], { id: ID, runId: RUN }, 'محمد', new Date(NOW))).toEqual({ ok: true });
    expect(updates[0].query).toContain(`runId: { eq: "${RUN}" }, status: { eq: RUNNING }`);
    expect(updates[0].data).toEqual({ stopRequestedAt: new Date(NOW).toISOString(), stopRequestedBy: 'محمد' });
  });

  it('answers ok:false for a run that ended or a newer run replaced', async () => {
    expect(await requestStop(fakeApi(row({ status: 'DONE' })).api, [crm], { id: ID, runId: RUN }, 'محمد', new Date(NOW))).toMatchObject({ ok: false });
    const replaced = fakeApi(row({ runId: '00000000-0000-4000-8000-00000000000b' }));
    expect(await requestStop(replaced.api, [crm], { id: ID, runId: RUN }, 'محمد', new Date(NOW))).toMatchObject({ ok: false });
    expect(replaced.updates).toEqual([]);
  });

  it('refuses a run that stopped beating, since nothing is left to read the stop', async () => {
    const dead = fakeApi(row({ heartbeatAt: ago(61) }));
    expect(await requestStop(dead.api, [crm], { id: ID, runId: RUN }, 'محمد', new Date(NOW))).toMatchObject({ ok: false });
    expect(dead.updates).toEqual([]);
  });

  it('refuses a job that cannot stop between its units, and a malformed id', async () => {
    const office = fakeApi(row({ jobKey: 'crm.officeNightly' }));
    expect(await requestStop(office.api, [crm], { id: ID, runId: RUN }, 'محمد', new Date(NOW))).toMatchObject({ ok: false });
    expect(office.updates).toEqual([]);
    expect(await requestStop(fakeApi(row()).api, [crm], { id: 'x") { id } }', runId: RUN }, 'محمد', new Date(NOW))).toMatchObject({ ok: false });
  });
});
