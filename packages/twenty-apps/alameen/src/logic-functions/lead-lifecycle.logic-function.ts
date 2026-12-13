import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { firstReplies, leadsReminded, type RemindedRow } from 'src/command-center/crm/lead-events';
import { emitFromJob } from 'src/command-center/emit';
import { LOGIC_FUNCTION_B6C, uid } from 'src/ids';
import { createApi, WITH_DELETED } from 'src/jobs/api';
import { callAssignee } from 'src/jobs/freshness';
import {
  CHAIN_STEPS,
  chainStep,
  LEAD_TASK_KIND,
  leadTaskTitle,
  livePeriod,
  planLeads,
  replyMinutes,
  silentDays,
  type LeadPerson,
} from 'src/jobs/lead-lifecycle';
import { tracked } from 'src/running/track';

type PersonRow = {
  id: string;
  name: { firstName: string | null; lastName: string | null } | null;
  createdAt: string;
  buyerStage: string | null;
  sellerStage: string | null;
  lostReason: string | null;
  followUpAt: string | null;
  bookedAt: string | null;
  leadSource: string | null;
  firstMessageAt: string | null;
  firstReplyAt: string | null;
  replySpeed: string | null;
};
type Task = { id: string; createdAt: string; deletedAt: string | null };

const date = (value: string | null) => (value === null ? null : new Date(value));
const fullName = (name: PersonRow['name']) => `${name?.firstName ?? ''} ${name?.lastName ?? ''}`.trim();
const guardOf = (value: string | null) => (value === null ? 'replySpeed: { is: NULL }' : `replySpeed: { eq: ${value} }`);

// Daily: a lead that went quiet gets a nudge task, then an escalation, then a "close it?" task, each a few days
// after the one before; a new contact, a stage move or a plan in the future settles the open ones. Also fills
// a lead's first reply time from its first call and derives replySpeed. The job never writes a stage: the close
// task asks Mohamed, who sets ضاع himself. `payload.now` is the verify steps' clock.
const handler = async (payload?: { now?: string }) => {
  const started = Date.now();
  const now = payload?.now ? new Date(payload.now) : new Date(started);
  const api = createApi();

  // LEAD_ASSIGNEE_EMAIL is the app variable set in Settings → Applications → عقارات الأمين.
  const members = await api.readAll<{ id: string; userEmail: string | null }>('workspaceMembers', 'id userEmail');
  const assigneeId = callAssignee(members, process.env.LEAD_ASSIGNEE_EMAIL);

  const rows = await api.readAll<PersonRow>(
    'people',
    'id name { firstName lastName } createdAt buyerStage sellerStage lostReason followUpAt bookedAt leadSource firstMessageAt firstReplyAt replySpeed',
    '{ or: [{ buyerStage: { is: NOT_NULL } }, { sellerStage: { is: NOT_NULL } }] }',
  );
  const people: LeadPerson[] = rows.map((row) => ({
    ...row,
    name: fullName(row.name),
    createdAt: new Date(row.createdAt),
    followUpAt: date(row.followUpAt),
    bookedAt: date(row.bookedAt),
    firstMessageAt: date(row.firstMessageAt),
    firstReplyAt: date(row.firstReplyAt),
  }));
  const ids = people.map((p) => p.id);
  const calls = await api.readWhereIn<{ personId: string; calledAt: string; outcome: string | null }>('calls', 'personId calledAt outcome', 'personId', ids);
  const questions = await api.readWhereIn<{ askedById: string; askedAt: string }>('listingQuestions', 'askedById askedAt', 'askedById', ids);
  const { chains, replies } = planLeads(
    people,
    calls.map((c) => ({ ...c, calledAt: new Date(c.calledAt) })),
    questions.map((q) => ({ ...q, askedAt: new Date(q.askedAt) })),
    now,
  );

  // The live periods and their tasks. A task deleted by a user still counts as its step done and stays deleted.
  const live = chains.flatMap((chain) => {
    const period = livePeriod(chain, now);
    return period ? [{ chain, period }] : [];
  });
  const liveIds = new Set(live.flatMap(({ period }) => CHAIN_STEPS.map((step) => period.ids[step])));
  const existing = new Map((await api.readWhereIn<Task>('tasks', 'id createdAt deletedAt', 'id', [...liveIds], WITH_DELETED)).map((t) => [t.id, t]));

  const newTasks = live.flatMap(({ chain, period }) => {
    const tasks = Object.fromEntries(
      CHAIN_STEPS.flatMap((step) => {
        const task = existing.get(period.ids[step]);
        return task ? [[step, { createdAt: new Date(task.createdAt) }]] : [];
      }),
    );
    const outcome = chainStep({ ...chain, tasks }, now);
    if (outcome.kind === 'none') return [];
    return [
      {
        id: period.ids[outcome.step],
        title: leadTaskTitle(outcome.step, outcome.reason, chain.name),
        taskKind: LEAD_TASK_KIND[outcome.step],
        assigneeId,
        status: 'TODO',
        dueAt: now.toISOString(),
        // The step clock is the job's: the next step counts from this createdAt.
        createdAt: now.toISOString(),
      },
    ];
  });
  const tasksCreated = await api.createMany('Task', 'Tasks', newTasks);
  for (const task of newTasks) existing.set(task.id, { id: task.id, createdAt: task.createdAt, deletedAt: null });

  // Every live task that is not trashed has its person target; a run that stopped between the two creates it now.
  const periodTasks = live.flatMap(({ chain, period }) =>
    CHAIN_STEPS.flatMap((step) => {
      const task = existing.get(period.ids[step]);
      return task && !task.deletedAt ? [{ chain, period, step, task }] : [];
    }),
  );
  const targets = periodTasks.map(({ chain, task }) => ({ id: uid(`${task.id}.person`), taskId: task.id, targetPersonId: chain.personId }));
  const existingTargets = new Set(
    (await api.readWhereIn<{ id: string }>('taskTargets', 'id', 'id', targets.map((t) => t.id), WITH_DELETED)).map((t) => t.id),
  );
  const targetsCreated = await api.createMany('TaskTarget', 'TaskTargets', targets.filter((t) => !existingTargets.has(t.id)));

  // Open lead tasks of an ended period (a contact, a stage move, a plan, SPAM, a trashed person) are done.
  const open = await api.readAll<{ id: string; assigneeId: string | null }>(
    'tasks',
    'id assigneeId',
    `{ status: { in: [TODO, IN_PROGRESS] }, createdBy: { source: { eq: APPLICATION } },
       taskKind: { in: [${Object.values(LEAD_TASK_KIND).join(', ')}] } }`,
  );
  const settled = open.filter((t) => !liveIds.has(t.id));
  const tasksDone = await api.updateByValue('Task', 'Tasks', settled.map((t) => ({ id: t.id, value: true })), () => ({ status: 'DONE' }), 'status: { in: [TODO, IN_PROGRESS] }');

  // Open lead tasks nobody holds go to the lead assignee; a task someone was given stays theirs.
  const unassigned = assigneeId ? open.filter((t) => t.assigneeId === null && liveIds.has(t.id)) : [];
  const tasksAssigned = await api.updateByValue('Task', 'Tasks', unassigned.map((t) => ({ id: t.id, value: assigneeId })), (value) => ({ assigneeId: value }), 'assigneeId: { is: NULL }');

  // firstReplyAt only while empty, so a typed time wins; replySpeed guarded on the value it was read with, one
  // update per value it changes from.
  const firstReplyAt = await api.updateByValue(
    'Person',
    'People',
    replies.flatMap((r) => (r.fillFirstReplyAt ? [{ id: r.personId, value: r.fillFirstReplyAt.toISOString() }] : [])),
    (value) => ({ firstReplyAt: value }),
    'firstReplyAt: { is: NULL }',
  );
  const speedChanges = replies.filter((r) => r.speed !== r.speedRead);
  let replySpeed = 0;
  for (const from of new Set(speedChanges.map((r) => r.speedRead))) {
    replySpeed += await api.updateByValue(
      'Person',
      'People',
      speedChanges.filter((r) => r.speedRead === from).map((r) => ({ id: r.personId, value: r.speed })),
      (value) => ({ replySpeed: value }),
      guardOf(from),
    );
  }

  // Events last, derived from what exists rather than what this run made, so a run that stopped after a task
  // but before its event writes the event now. Ids already there are left out before the create.
  const reminded: RemindedRow[] = periodTasks.map(({ chain, period, step, task }) => {
    const at = new Date(task.createdAt);
    return { personId: chain.personId, name: chain.name, side: chain.side, stage: chain.stage, step, reason: period.reason, anchor: period.anchor, silentDays: silentDays(period.anchor, at), at };
  });
  const answered = replies.flatMap((r) =>
    (r.speed === 'IN_5' || r.speed === 'LATE') && r.inbound && r.firstReplyAt
      ? [{ personId: r.personId, name: r.name, at: r.firstReplyAt, minutes: replyMinutes(r.inbound, r.firstReplyAt), kept: r.speed === 'IN_5' }]
      : [],
  );
  const eventRows = [...leadsReminded(reminded), ...firstReplies(answered)];
  const emitted = new Set(
    (await api.readWhereIn<{ id: string }>('opsEvents', 'id', 'id', eventRows.map((e) => e.id), WITH_DELETED)).map((e) => e.id),
  );
  const events = await emitFromJob(api, eventRows.filter((e) => !emitted.has(e.id)));

  const summary = {
    read: { members: members.length, assigned: assigneeId !== null, people: people.length, calls: calls.length, questions: questions.length, liveChains: live.length, openLeadTasks: open.length },
    written: { tasks: tasksCreated, taskTargets: targetsCreated, tasksDone, tasksAssigned, firstReplyAt, replySpeed, events: events.emitted, eventsFailed: events.failed },
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B6C.leadLifecycle,
  name: 'lead-lifecycle',
  description: 'Daily: remind about quiet leads (nudge, escalation, close), settle old reminders, fill first-reply times',
  timeoutSeconds: 120,
  handler: tracked(crm, 'leadLifecycle', handler),
  // 06:15 worker local time, 15 minutes after listing-freshness: the reminders are there in the morning.
  cronTriggerSettings: { pattern: '15 6 * * *' },
});
