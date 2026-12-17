import { describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { GROUPS_DECISIONS, replyCheckItem } from 'src/command-center/groups/decisions';
import { AUTO_MIN_MARKED, cairoDay, cairoHour, decide, gapMinutes, REPLY_RULES, templateScores, type AgentPost, type AgentState } from 'src/groups/agent';
import { pauseReplies, runGroupReply } from 'src/groups/agent-run';
import { chooseTemplate, draftReply, sourceCode } from 'src/groups/draft';
import { loadTestPosts, TEST_AREAS } from 'src/groups/eval';
import { rulesSorter } from 'src/groups/rules';
import { type createApi } from 'src/jobs/api';
import { MODULES } from 'src/command-center/registry';

// Cairo is UTC+2 in December and UTC+3 in summer (it has had daylight saving since 2023).
const NOON = new Date('2026-12-14T10:00:00Z');
const FRESH: AgentPost = { id: 'post-1', draftReply: 'أهلاً بحضرتك', postedAt: '2026-12-14T09:30:00Z', createdAt: '2026-12-14T09:30:00Z' };
const EMPTY: AgentState = { sentToday: 0, last: null };

describe('Cairo time', () => {
  it('reads the hour and the day in Cairo, not the worker\'s zone', () => {
    expect(cairoHour(new Date('2026-12-14T06:59:00Z'))).toBe(8);
    expect(cairoHour(new Date('2026-12-14T07:00:00Z'))).toBe(9);
    expect(cairoDay(new Date('2026-12-14T22:30:00Z'))).toBe('2026-12-15');
    expect(cairoDay(new Date('2026-12-14T21:59:00Z'))).toBe('2026-12-14');
  });
});

describe('decide', () => {
  it('turns the group\'s reply mode into the action', () => {
    expect(decide(FRESH, { replyMode: 'DM_ONLY' }, EMPTY, NOON)).toEqual({ action: 'WOULD_DM', reply: 'أهلاً بحضرتك' });
    expect(decide(FRESH, { replyMode: 'PUBLIC_OK' }, EMPTY, NOON)).toEqual({ action: 'WOULD_COMMENT', reply: 'أهلاً بحضرتك' });
    expect(decide(FRESH, { replyMode: 'SKIP' }, EMPTY, NOON)).toEqual({ action: 'SKIPPED', reply: 'أهلاً بحضرتك' });
  });

  it('holds outside 9:00 to 21:00 Cairo', () => {
    const at = (iso: string) => decide({ ...FRESH, postedAt: '2026-12-14T00:00:00Z' }, { replyMode: 'DM_ONLY' }, EMPTY, new Date(iso));
    expect(at('2026-12-14T06:59:00Z')).toEqual({ hold: 'hours' }); // 08:59
    expect(at('2026-12-14T07:00:00Z')).toMatchObject({ action: 'WOULD_DM' }); // 09:00
    expect(at('2026-12-14T18:59:00Z')).toMatchObject({ action: 'WOULD_DM' }); // 20:59
    expect(at('2026-12-14T19:00:00Z')).toEqual({ hold: 'hours' }); // 21:00
  });

  it('holds at 20 would-sends today, and a SKIPPED one is not a send', () => {
    expect(decide(FRESH, { replyMode: 'DM_ONLY' }, { sentToday: REPLY_RULES.dailyCap - 1, last: null }, NOON)).toMatchObject({ action: 'WOULD_DM' });
    expect(decide(FRESH, { replyMode: 'DM_ONLY' }, { sentToday: REPLY_RULES.dailyCap, last: null }, NOON)).toEqual({ hold: 'cap' });
    expect(decide(FRESH, { replyMode: 'SKIP' }, { sentToday: REPLY_RULES.dailyCap, last: null }, NOON)).toMatchObject({ action: 'SKIPPED' });
  });

  it('waits a deterministic 5 to 20 minutes after the last would-send', () => {
    for (const id of ['a', 'post-1', 'b2f0e1c4-0000-4000-8000-000000000001']) {
      const gap = gapMinutes(id);
      expect(gapMinutes(id)).toBe(gap);
      expect(gap).toBeGreaterThanOrEqual(REPLY_RULES.minGapMinutes);
      expect(gap).toBeLessThanOrEqual(REPLY_RULES.maxGapMinutes);
    }
    const gap = gapMinutes('last');
    const sentAt = (minutesAgo: number) => ({ sentToday: 1, last: { postId: 'last', at: new Date(NOON.getTime() - minutesAgo * 60_000).toISOString() } });
    expect(decide(FRESH, { replyMode: 'DM_ONLY' }, sentAt(gap - 1), NOON)).toEqual({ hold: 'gap' });
    expect(decide(FRESH, { replyMode: 'DM_ONLY' }, sentAt(gap), NOON)).toMatchObject({ action: 'WOULD_DM' });
  });

  it('skips a post older than 24 hours instead of holding it, even at night', () => {
    const old = { ...FRESH, postedAt: '2026-12-13T09:00:00Z' };
    expect(decide(old, { replyMode: 'DM_ONLY' }, EMPTY, NOON)).toEqual({ action: 'SKIPPED', reply: 'أهلاً بحضرتك' });
    expect(decide(old, { replyMode: 'DM_ONLY' }, EMPTY, new Date('2026-12-14T23:30:00Z'))).toMatchObject({ action: 'SKIPPED' });
    // No postedAt: its createdAt counts.
    expect(decide({ ...old, postedAt: null, createdAt: '2026-12-14T09:00:00Z' }, { replyMode: 'DM_ONLY' }, EMPTY, NOON)).toMatchObject({ action: 'WOULD_DM' });
  });

  it('does not decide a post with no draft', () => {
    expect(decide({ ...FRESH, draftReply: null }, { replyMode: 'DM_ONLY' }, EMPTY, NOON)).toEqual({ hold: 'draft' });
  });

  it('skips an old post with no draft, so it is not held and read by every run for ever', () => {
    expect(decide({ ...FRESH, draftReply: '', postedAt: '2026-12-13T09:00:00Z' }, { replyMode: 'DM_ONLY' }, EMPTY, NOON)).toEqual({ action: 'SKIPPED', reply: '' });
  });
});

describe('templateScores', () => {
  const marks = (right: number, wrong: number) => [
    ...Array.from({ length: right }, () => ({ template: 'MATCH', agentMark: 'RIGHT' as const })),
    ...Array.from({ length: wrong }, () => ({ template: 'MATCH', agentMark: 'WRONG' as const })),
  ];

  it('needs 30 marks at 95% before a template is ready', () => {
    expect(templateScores(marks(29, 0)).MATCH).toMatchObject({ right: 29, marked: 29, rate: 1, autoReady: false });
    expect(templateScores(marks(29, 1)).MATCH.autoReady).toBe(true); // 96.7%
    expect(templateScores(marks(28, 2)).MATCH.autoReady).toBe(false); // 93.3%
    expect(AUTO_MIN_MARKED).toBe(30);
  });

  it('scores each template apart and ignores unmarked posts', () => {
    const scores = templateScores([...marks(2, 1), { template: 'BROKER', agentMark: 'RIGHT' }, { template: 'BROKER', agentMark: null }, { template: null, agentMark: 'RIGHT' }]);
    expect(Object.keys(scores).sort()).toEqual(['BROKER', 'MATCH']);
    expect(scores.BROKER.marked).toBe(1);
  });
});

describe('the would-post log on the test set', () => {
  it('gives every request post a would-send or a skip with a reply', async () => {
    const sorter = rulesSorter(TEST_AREAS);
    let decided = 0;
    for (const post of loadTestPosts()) {
      const sorted = await sorter.sort(post.text);
      if (sorted.label !== 'REQUEST') continue;
      const code = sourceCode(post.postId);
      const template = chooseTemplate(sorted, 0);
      const draft = draftReply({ template, code, whatsapp: '01099990001', wish: sorted.wish, matches: 0 });
      // Each post gets its own empty day, so only the rules on the post itself are under test.
      const decision = decide({ id: post.postId, draftReply: draft, postedAt: '2026-12-14T09:30:00Z', createdAt: '2026-12-14T09:30:00Z' }, { replyMode: 'DM_ONLY' }, EMPTY, NOON);
      expect(decision, post.postId).toHaveProperty('action');
      if ('action' in decision) expect(decision.reply.length, post.postId).toBeGreaterThan(0);
      decided++;
    }
    expect(decided).toBeGreaterThan(10);
  });
});

type Row = Record<string, unknown>;
const fakeApi = (pending: Row[], sent: Row[] = []) => {
  const writes: { value: Row; guard: string }[] = [];
  const api = {
    calls: () => 0,
    gql: vi.fn(async () => ({ groupPosts: { edges: pending.map((node) => ({ node })) } })),
    readAll: vi.fn(async () => sent),
    updateByValue: vi.fn(async (_s: string, _p: string, changes: { value: Row }[], _d: unknown, guard: string) => {
      writes.push({ value: changes[0].value, guard });
      return 1;
    }),
  };
  return { api: api as unknown as ReturnType<typeof createApi>, writes };
};
const post = (id: string, postedAt: string, replyMode = 'DM_ONLY'): Row => ({ id, postedAt, createdAt: postedAt, draftReply: `رد ${id}`, group: { replyMode } });

describe('runGroupReply', () => {
  it('sends one would-send per run, oldest first, and holds the rest', async () => {
    const { api, writes } = fakeApi([post('p1', '2026-12-14T08:00:00Z'), post('p2', '2026-12-14T08:30:00Z')]);
    const summary = await runGroupReply(api, { now: NOON });
    expect(summary).toMatchObject({ decided: 1, wouldSend: 1, skipped: 0 });
    expect(writes).toHaveLength(1);
    expect(writes[0].value).toMatchObject({ agentAction: 'WOULD_DM', agentReply: 'رد p1', agentAt: NOON.toISOString() });
    expect(writes[0].guard).toContain('replyStatus: { eq: OPEN }');
  });

  it('lets skipped posts through without using the run\'s one send', async () => {
    const { api, writes } = fakeApi([post('p0', '2026-12-10T08:00:00Z'), post('p1', '2026-12-14T08:00:00Z')]);
    const summary = await runGroupReply(api, { now: NOON });
    expect(summary).toMatchObject({ decided: 2, wouldSend: 1, skipped: 1 });
    expect(writes.map((w) => w.value.agentAction)).toEqual(['SKIPPED', 'WOULD_DM']);
  });

  it('counts holds by reason and writes nothing at night', async () => {
    const { api, writes } = fakeApi([post('p1', '2026-12-14T00:00:00Z')]);
    const summary = await runGroupReply(api, { now: new Date('2026-12-14T01:00:00Z') });
    expect(summary.held).toEqual({ hours: 1, cap: 0, gap: 0 });
    expect(writes).toEqual([]);
  });

  it('holds on the cap from today\'s Cairo would-sends only', async () => {
    const today = Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, agentAt: `2026-12-14T0${i % 8}:00:00Z` }));
    const lateYesterday = { id: 'y', agentAt: '2026-12-13T21:30:00Z' }; // 23:30 Cairo, the day before
    const { api, writes } = fakeApi([post('p1', '2026-12-14T08:00:00Z')], [...today.slice(0, 19), lateYesterday]);
    expect((await runGroupReply(api, { now: NOON })).held.cap).toBe(0);
    expect(writes).toHaveLength(1);
    const full = fakeApi([post('p1', '2026-12-14T08:00:00Z')], today);
    expect((await runGroupReply(full.api, { now: NOON })).held.cap).toBe(1);
    expect(full.writes).toEqual([]);
  });
});

describe('POST /s/group-replies-pause', () => {
  const pauseApi = (row: Row | null) => {
    const gql = vi.fn(async (query: string, _variables?: Row) => (query.includes('updateOpsSwitches') ? { updateOpsSwitches: [{ id: 'x' }] } : {}));
    const api = { gql, readAll: vi.fn(async () => (row ? [row] : [])), createMany: vi.fn(async (_s: string, _p: string, _rows: Row[]) => 1) };
    return { api: api as unknown as ReturnType<typeof createApi>, gql, createMany: api.createMany };
  };

  it('refuses a body with no usable reason', async () => {
    const { api } = pauseApi(null);
    for (const body of [null, {}, { reason: 5 }, { reason: '' }, { reason: 'x'.repeat(201) }]) expect(await pauseReplies(api, MODULES, body, NOON)).toHaveProperty('error');
  });

  it('turns the switch off, naming Facebook and the reason', async () => {
    const { api, createMany } = pauseApi(null);
    expect(await pauseReplies(api, MODULES, { reason: 'checkpoint' }, NOON)).toEqual({ ok: true });
    expect(createMany.mock.calls[0][2][0]).toMatchObject({ off: true, changedBy: 'فيسبوك: checkpoint', switchKey: 'groups.replies' });
  });

  it('writes nothing when the switch is already off', async () => {
    const { api, gql, createMany } = pauseApi({ off: true, version: 'v1', deletedAt: null });
    expect(await pauseReplies(api, MODULES, { reason: 'checkpoint' }, NOON)).toEqual({ ok: true, alreadyOff: true });
    expect(gql).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });

  it('flips a switch that is on, with its current version', async () => {
    const { api, gql } = pauseApi({ off: false, version: '11111111-1111-4111-8111-111111111111', deletedAt: null });
    expect(await pauseReplies(api, MODULES, { reason: 'login' }, NOON)).toEqual({ ok: true });
    expect(gql.mock.calls[0][0]).toContain('11111111-1111-4111-8111-111111111111');
  });

  it('reads the switch again and retries once when it changed under it', async () => {
    const rows = [{ off: false, version: '11111111-1111-4111-8111-111111111111', deletedAt: null }, { off: false, version: '22222222-2222-4222-8222-222222222222', deletedAt: null }];
    let read = 0;
    let flips = 0;
    const gql = vi.fn(async (query: string) => (query.includes('updateOpsSwitches') ? { updateOpsSwitches: flips++ === 0 ? [] : [{ id: 'x' }] } : {}));
    const api = { gql, readAll: vi.fn(async () => [rows[Math.min(read++ >> 1, 1)]]), createMany: vi.fn(async () => 1) } as unknown as ReturnType<typeof createApi>;
    expect(await pauseReplies(api, MODULES, { reason: 'checkpoint' }, NOON)).toEqual({ ok: true });
    expect(flips).toBe(2);
  });

  it('gives up with the reason after one retry', async () => {
    const gql = vi.fn(async (query: string) => (query.includes('updateOpsSwitches') ? { updateOpsSwitches: [] } : {}));
    const api = { gql, readAll: vi.fn(async () => [{ off: false, version: '11111111-1111-4111-8111-111111111111', deletedAt: null }]), createMany: vi.fn(async () => 1) } as unknown as ReturnType<typeof createApi>;
    expect(await pauseReplies(api, MODULES, { reason: 'checkpoint' }, NOON)).toHaveProperty('error');
  });
});

describe('reply.check', () => {
  const open = { id: 'g1', postId: '1', agentAction: 'WOULD_DM' as const, agentReply: 'نص الرد', agentAt: NOON.toISOString(), createdAt: NOON.toISOString(), template: 'MATCH', group: { name: 'عقارات دسوق' } };

  it('shows what the agent would send and the template\'s record', () => {
    const item = replyCheckItem(open, templateScores([{ template: 'MATCH', agentMark: 'RIGHT' }, { template: 'MATCH', agentMark: 'WRONG' }]));
    expect(item.line).toContain('الوكيل كان هيبعت رسالة على طلب في');
    expect(item.detail).toBe('عندنا مطابق: 1 صح من 2 · محتاج 30 بـ 95% عشان يشتغل لوحده');
    expect(item.copy).toBe('نص الرد');
    expect(replyCheckItem({ ...open, agentAction: 'WOULD_COMMENT' }, {}).line).toContain('تعليق');
  });

  it('says a template is ready once it has earned it', () => {
    const marks = Array.from({ length: 30 }, () => ({ template: 'MATCH', agentMark: 'RIGHT' as const }));
    expect(replyCheckItem(open, templateScores(marks)).detail).toContain('جاهز يشتغل لوحده');
  });

  it('reads the open ones and the marks in two queries, none repeating a root field in one document', async () => {
    const readAll = vi.fn(async (_p: string, fields: string) => (fields.includes('postId') ? [open] : []));
    const items = await GROUPS_DECISIONS['reply.check'].read({ readAll } as unknown as Api, NOON);
    expect(items).toHaveLength(1);
    expect(readAll).toHaveBeenCalledTimes(2);
  });

  it('marks صح only on a post with a decision', async () => {
    const gql = vi.fn(async (_query: string, _variables?: Row) => ({ updateGroupPosts: [{ id: 'g1' }] }));
    expect(await GROUPS_DECISIONS['reply.check'].approve!.run({ gql } as unknown as Api, 'g1', NOON)).toBe(true);
    expect(gql.mock.calls[0][1]).toEqual({ data: { agentMark: 'RIGHT' } });
  });
});
