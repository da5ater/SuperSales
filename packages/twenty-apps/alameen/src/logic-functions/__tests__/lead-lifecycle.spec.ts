import { beforeEach, describe, expect, it, vi } from 'vitest';

import { leadTaskId } from 'src/jobs/lead-lifecycle';
import leadLifecycle from 'src/logic-functions/lead-lifecycle.logic-function';

const DAY = 86_400_000;
const MIN = 60_000;
const NOW = new Date('2026-12-20T06:15:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

type Row = Record<string, unknown> & { id: string };

// A small Twenty in memory: tables by plural name, creates that fail on a taken id, updates that honour the
// guards the job uses (status open, assignee empty, firstReplyAt empty, replySpeed as read).
const twenty = vi.hoisted(() => ({
  eventsDown: false,
  tables: {} as Record<string, Row[]>,
  updates: [] as { plural: string; ids: string[]; data: object; guard: string }[],
}));

vi.mock('src/jobs/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('src/jobs/api')>()),
  createApi: () => {
    const table = (plural: string) => (twenty.tables[plural] ??= []);
    const open = (t: Row) => (t.status === 'TODO' || t.status === 'IN_PROGRESS') && !t.deletedAt;
    const updateByValueIds = async (_singular: string, plural: string, changes: readonly { id: string; value: unknown }[], data: (value: unknown) => object, guard = '') => {
      const written: string[] = [];
      for (const { id, value } of changes) {
        const row = table(plural.toLowerCase()).find((r) => r.id === id);
        if (!row) continue;
        if (guard.includes('status: { in: [TODO, IN_PROGRESS] }') && !open(row)) continue;
        if (guard.includes('assigneeId: { is: NULL }') && row.assigneeId !== null) continue;
        if (guard.includes('firstReplyAt: { is: NULL }') && row.firstReplyAt !== null) continue;
        const speed = /replySpeed: \{ (?:eq: (\w+)|is: NULL) \}/.exec(guard);
        if (speed && row.replySpeed !== (speed[1] ?? null)) continue;
        Object.assign(row, data(value));
        written.push(id);
      }
      if (changes.length) twenty.updates.push({ plural, ids: changes.map((c) => c.id), data: data(changes[0].value), guard });
      return written;
    };
    return {
      readAll: async (plural: string, _fields: string, filter = '') => {
        if (plural === 'workspaceMembers') return [{ id: 'member', userEmail: 'mohamed@example.com' }];
        if (plural === 'tasks') return table('tasks').filter((t) => open(t) && filter.includes(String(t.taskKind)));
        return table(plural);
      },
      readWhereIn: async (plural: string, _fields: string, field: string, values: readonly string[]) =>
        table(plural).filter((r) => values.includes(String(r[field]))),
      createMany: async (_singular: string, plural: string, rows: readonly Row[]) => {
        const name = plural[0].toLowerCase() + plural.slice(1);
        if (name === 'opsEvents' && twenty.eventsDown) throw new Error('GraphQL graphql 500: events down');
        if (rows.some((r) => table(name).some((t) => t.id === r.id))) throw new Error('A duplicate entry was detected');
        table(name).push(...rows.map((r) => ({ deletedAt: null, ...r })));
        return rows.length;
      },
      updateByValueIds,
      updateByValue: async (...args: Parameters<typeof updateByValueIds>) => (await updateByValueIds(...args)).length,
      calls: () => 0,
    };
  },
}));

type Summary = { written: Record<string, number> };
const run = (now = NOW) => leadLifecycle.config.handler({ now: now.toISOString() } as never) as Promise<Summary>;
const ZERO = { tasks: 0, taskTargets: 0, tasksDone: 0, tasksAssigned: 0, firstReplyAt: 0, replySpeed: 0, events: 0, eventsFailed: 0 };

const person = (id: string, over: object = {}): Row => ({
  id,
  name: { firstName: 'مشتري', lastName: id },
  createdAt: ago(3 * DAY),
  buyerStage: 'STARTED',
  sellerStage: null,
  lostReason: null,
  followUpAt: null,
  bookedAt: null,
  // We started these: no reply time to measure, unless a test says otherwise.
  leadSource: 'DIRECT_OUTREACH',
  firstMessageAt: null,
  firstReplyAt: null,
  replySpeed: null,
  ...over,
});
const nudgeOf = (id: string, anchor = ago(3 * DAY)) => leadTaskId({ personId: id, side: 'buyer', stage: 'STARTED', anchor: new Date(anchor) }, 'nudge');

describe('lead-lifecycle', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Object.assign(twenty, { eventsDown: false, tables: { people: [person('quiet')] }, updates: [] });
  });

  it('gives a buyer quiet for 3 days a nudge task, its person target and its event, assigned to the only member', async () => {
    const { written } = await run();
    expect(written).toEqual({ ...ZERO, tasks: 1, taskTargets: 1, events: 1 });
    const [task] = twenty.tables.tasks;
    expect(task).toMatchObject({ id: nudgeOf('quiet'), taskKind: 'LEAD_NUDGE', status: 'TODO', assigneeId: 'member', createdAt: NOW.toISOString(), title: 'عميل ساكت · مفيش تواصل: مشتري quiet' });
    expect(twenty.tables.taskTargets).toEqual([expect.objectContaining({ taskId: task.id, targetPersonId: 'quiet' })]);
    expect(twenty.tables.opsEvents[0]).toMatchObject({ eventType: 'crm.lead.reminded', subjectId: 'quiet', name: 'مشتري ساكت من 3 يوم (مفيش تواصل): ⁨مشتري quiet⁩' });
  });

  it('writes nothing on a second run over the same data', async () => {
    await run();
    twenty.updates = [];
    expect((await run()).written).toEqual(ZERO);
    expect(twenty.updates).toEqual([]);
  });

  it('converges after a crash: a task with no target and no event gets only those', async () => {
    twenty.tables.tasks = [{ id: nudgeOf('quiet'), createdAt: ago(MIN), deletedAt: null, status: 'TODO', taskKind: 'LEAD_NUDGE', assigneeId: 'member' }];
    expect((await run()).written).toEqual({ ...ZERO, taskTargets: 1, events: 1 });
  });

  it('keeps a task someone trashed trashed, with no target, and still counts it as the nudge', async () => {
    twenty.tables.tasks = [{ id: nudgeOf('quiet'), createdAt: ago(3 * DAY), deletedAt: ago(DAY), status: 'TODO', taskKind: 'LEAD_NUDGE', assigneeId: null }];
    const { written } = await run();
    // Three days after the trashed nudge: the escalation, with its target and event, and nothing for the nudge.
    expect(written).toEqual({ ...ZERO, tasks: 1, taskTargets: 1, events: 1 });
    expect(twenty.tables.tasks[1]).toMatchObject({ taskKind: 'LEAD_ESCALATION' });
  });

  it('writes its tasks when the events cannot be written, and counts the events it lost', async () => {
    twenty.eventsDown = true;
    expect((await run()).written).toEqual({ ...ZERO, tasks: 1, taskTargets: 1, eventsFailed: 1 });
    twenty.eventsDown = false;
    expect((await run()).written).toEqual({ ...ZERO, events: 1 });
  });

  it('settles an open reminder of an ended period and keeps a task someone holds theirs', async () => {
    await run();
    // A call answered yesterday ends the period: its nudge is done, and nothing is due in the new one yet.
    twenty.tables.calls = [{ id: 'c', personId: 'quiet', calledAt: ago(DAY), outcome: 'INTERESTED' }];
    twenty.tables.tasks.push({ id: 'held', createdAt: ago(DAY), deletedAt: null, status: 'TODO', taskKind: 'LEAD_CLOSE', assigneeId: 'dad' });
    const { written } = await run();
    expect(written).toEqual({ ...ZERO, tasksDone: 2 });
    expect(twenty.tables.tasks.map((t) => [t.status, t.assigneeId])).toEqual([['DONE', 'member'], ['DONE', 'dad']]);
  });

  it('gives an open live reminder nobody holds to the assignee, and leaves one someone holds', async () => {
    twenty.tables.people.push(person('held'));
    twenty.tables.tasks = [
      { id: nudgeOf('quiet'), createdAt: ago(MIN), deletedAt: null, status: 'TODO', taskKind: 'LEAD_NUDGE', assigneeId: null },
      { id: nudgeOf('held'), createdAt: ago(MIN), deletedAt: null, status: 'TODO', taskKind: 'LEAD_NUDGE', assigneeId: 'dad' },
    ];
    expect((await run()).written).toMatchObject({ tasks: 0, tasksAssigned: 1 });
    expect(twenty.tables.tasks.map((t) => t.assigneeId)).toEqual(['member', 'dad']);
  });

  it('fills an empty firstReplyAt from the first call, guarded on it being empty, and leaves a typed one alone', async () => {
    const inbound = ago(DAY);
    twenty.tables.people = [
      person('fill', { firstMessageAt: inbound, buyerStage: 'DEAL', leadSource: 'AD' }),
      person('typed', { firstMessageAt: inbound, firstReplyAt: ago(DAY - 20 * MIN), buyerStage: 'DEAL', leadSource: 'AD' }),
    ];
    twenty.tables.calls = [
      { id: 'c1', personId: 'fill', calledAt: ago(DAY - 3 * MIN), outcome: 'NO_ANSWER' },
      { id: 'c2', personId: 'typed', calledAt: ago(DAY - 2 * MIN), outcome: 'INTERESTED' },
    ];
    const { written } = await run();

    expect(written).toEqual({ ...ZERO, firstReplyAt: 1, replySpeed: 2, events: 2 });
    const fills = twenty.updates.filter((u) => 'firstReplyAt' in u.data);
    expect(fills).toEqual([{ plural: 'People', ids: ['fill'], data: { firstReplyAt: ago(DAY - 3 * MIN) }, guard: 'firstReplyAt: { is: NULL }' }]);
    expect(twenty.tables.people.map((p) => p.replySpeed)).toEqual(['IN_5', 'LATE']);
    expect(twenty.tables.opsEvents.map((e) => e.name)).toEqual(['اترد عليه في 3 دقيقة: ⁨مشتري fill⁩', 'اترد عليه متأخر: بعد 20 دقيقة: ⁨مشتري typed⁩']);
    expect((await run()).written).toEqual(ZERO);
  });

  it('guards a replySpeed change on the value it read, one update per old value', async () => {
    twenty.tables.people = [person('a', { firstMessageAt: ago(DAY), replySpeed: 'LATE', buyerStage: 'DEAL', leadSource: 'AD' }), person('b', { leadSource: 'DIRECT_OUTREACH', replySpeed: 'IN_5', buyerStage: 'DEAL' })];
    expect((await run()).written).toMatchObject({ replySpeed: 2 });
    expect(twenty.updates.map((u) => [u.ids, u.data, u.guard])).toEqual([
      [['a'], { replySpeed: 'NO_REPLY' }, 'replySpeed: { eq: LATE }'],
      [['b'], { replySpeed: null }, 'replySpeed: { eq: IN_5 }'],
    ]);
  });
});
