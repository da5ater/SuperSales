import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { listingsAged } from 'src/command-center/crm/events';
import { emitFromJob } from 'src/command-center/emit';
import { LOGIC_FUNCTION, uid } from 'src/ids';
import { createApi, WITH_DELETED } from 'src/jobs/api';
import {
  callAssignee,
  FRESHNESS_TASK_KIND,
  FRESHNESS_TASKS,
  freshnessStep,
  freshnessTaskId,
  isTaskSettled,
  staleBefore,
  type FreshnessStep,
  type FreshnessTaskKind,
  type ListingStatus,
} from 'src/jobs/freshness';
import { tracked } from 'src/running/track';

type Listing = { id: string; name: string | null; status: ListingStatus; lastConfirmedAt: string; ownerId: string | null };
type Task = { id: string; createdAt: string; deletedAt: string | null };

const period = (listing: { id: string; lastConfirmedAt: string }) => ({ id: listing.id, lastConfirmedAt: new Date(listing.lastConfirmedAt) });

// Daily: listings unconfirmed for 30 days get a call task and turn UNCONFIRMED; 7 days after that an
// escalation task; 14 days after it they are WITHDRAWN. Open freshness tasks of a listing confirmed again
// or withdrawn are marked done. Each write is guarded, so a rerun or a crash midway converges.
const handler = async () => {
  const started = Date.now();
  const now = new Date(started);
  const api = createApi();
  const cutoff = staleBefore(now).toISOString();

  // CALL_ASSIGNEE_EMAIL is the app variable set in Settings → Applications → عقارات الأمين.
  const members = await api.readAll<{ id: string; userEmail: string | null }>('workspaceMembers', 'id userEmail');
  const assigneeId = callAssignee(members, process.env.CALL_ASSIGNEE_EMAIL);

  const listings = await api.readAll<Listing>(
    'listings',
    'id name status lastConfirmedAt ownerId',
    `{ status: { in: [AVAILABLE, UNCONFIRMED] }, lastConfirmedAt: { lt: "${cutoff}" } }`,
  );

  // A task deleted by a user still exists for this lookup: it stays deleted, and its createdAt still dates the period.
  const kinds = Object.keys(FRESHNESS_TASKS) as FreshnessTaskKind[];
  const existing = new Map(
    (
      await api.readWhereIn<Task>('tasks', 'id createdAt deletedAt', 'id', listings.flatMap((l) => kinds.map((k) => freshnessTaskId(period(l), k))), WITH_DELETED)
    ).map((t) => [t.id, t]),
  );

  const steps = listings.map((listing) => {
    const call = existing.get(freshnessTaskId(period(listing), 'call'));
    const step = freshnessStep(
      {
        status: listing.status,
        lastConfirmedAt: new Date(listing.lastConfirmedAt),
        unconfirmedAt: call ? new Date(call.createdAt) : null,
        hasEscalationTask: existing.has(freshnessTaskId(period(listing), 'escalation')),
      },
      now,
    );
    return { listing, step };
  });

  // Ensure each wanted task and its targets (the listing, and the owner when there is one), then statuses.
  const taskFor: Partial<Record<FreshnessStep, FreshnessTaskKind>> = { unconfirm: 'call', escalate: 'escalation' };
  const wanted = steps.flatMap(({ listing, step }) => {
    const kind = taskFor[step];
    return kind ? [{ listing, kind }] : [];
  });
  const newTasks = wanted
    .map(({ listing, kind }) => ({
      id: freshnessTaskId(period(listing), kind),
      title: `${FRESHNESS_TASKS[kind]}: ${listing.name ?? ''}`.trim(),
      taskKind: FRESHNESS_TASK_KIND[kind],
      assigneeId,
      status: 'TODO',
      dueAt: now.toISOString(),
    }))
    .filter((t) => !existing.has(t.id));
  const targets = wanted.flatMap(({ listing, kind }) => {
    const task = freshnessTaskId(period(listing), kind);
    if (existing.get(task)?.deletedAt) return [];
    return [
      { id: uid(`${task}.listing`), taskId: task, targetListingId: listing.id },
      ...(listing.ownerId ? [{ id: uid(`${task}.owner`), taskId: task, targetPersonId: listing.ownerId }] : []),
    ];
  });
  const existingTargets = new Set(
    (await api.readWhereIn<{ id: string }>('taskTargets', 'id', 'id', targets.map((t) => t.id), WITH_DELETED)).map((t) => t.id),
  );
  const tasksCreated = await api.createMany('Task', 'Tasks', newTasks);
  const targetsCreated = await api.createMany('TaskTarget', 'TaskTargets', targets.filter((t) => !existingTargets.has(t.id)));

  // Each status write is guarded by the status and the stale lastConfirmedAt it was read with, so a
  // listing a user changed or confirmed since the read is left alone.
  const ids = (step: FreshnessStep) => steps.filter((s) => s.step === step).map((s) => ({ id: s.listing.id, value: true }));
  const stale = `lastConfirmedAt: { lt: "${cutoff}" }`;
  const moved = (written: string[]) => {
    const done = new Set(written);
    return listings.filter((l) => done.has(l.id));
  };
  const unconfirmed = moved(await api.updateByValueIds('Listing', 'Listings', ids('unconfirm'), () => ({ status: 'UNCONFIRMED' }), `status: { eq: AVAILABLE }, ${stale}`));
  const withdrawn = moved(await api.updateByValueIds('Listing', 'Listings', ids('withdraw'), () => ({ status: 'WITHDRAWN' }), `status: { eq: UNCONFIRMED }, ${stale}`));

  // Freshness tasks made before Task.taskKind existed are found once by their title and given their kind.
  const kindOfTitle = (title: string) =>
    (Object.keys(FRESHNESS_TASKS) as FreshnessTaskKind[]).find((kind) => title.startsWith(`${FRESHNESS_TASKS[kind]}:`));
  const untyped = await api.readAll<{ id: string; title: string }>(
    'tasks',
    'id title',
    `{ taskKind: { is: NULL }, createdBy: { source: { eq: APPLICATION } },
       or: [${Object.values(FRESHNESS_TASKS).map((title) => `{ title: { startsWith: ${JSON.stringify(`${title}:`)} } }`).join(', ')}] }`,
  );
  const kindsBackfilled = await api.updateByValue(
    'Task',
    'Tasks',
    untyped.flatMap((t) => {
      const kind = kindOfTitle(t.title);
      return kind ? [{ id: t.id, value: FRESHNESS_TASK_KIND[kind] }] : [];
    }),
    (taskKind) => ({ taskKind }),
    'taskKind: { is: NULL }',
  );

  // Open freshness tasks whose listing was confirmed again or withdrawn are done.
  const open = await api.readAll<{
    id: string;
    assigneeId: string | null;
    taskTargets: { edges: { node: { targetListingId: string | null } }[] };
  }>(
    'tasks',
    'id assigneeId taskTargets { edges { node { targetListingId } } }',
    `{ status: { in: [TODO, IN_PROGRESS] }, createdBy: { source: { eq: APPLICATION } },
       taskKind: { in: [${Object.values(FRESHNESS_TASK_KIND).join(', ')}] } }`,
  );
  const listingOf = new Map(
    open.flatMap((t) => t.taskTargets.edges.flatMap((e) => (e.node.targetListingId ? [[t.id, e.node.targetListingId] as const] : []))),
  );
  const targetListings = new Map(
    (await api.readWhereIn<Listing & { deletedAt: string | null }>('listings', 'id name status lastConfirmedAt ownerId deletedAt', 'id', [...new Set(listingOf.values())], WITH_DELETED))
      .filter((l) => !l.deletedAt)
      .map((l) => [l.id, l]),
  );
  const settled = [...listingOf].flatMap(([taskId, listingId]) => {
    const listing = targetListings.get(listingId);
    return listing && isTaskSettled(taskId, { ...period(listing), status: listing.status }) ? [{ id: taskId, value: true }] : [];
  });
  const tasksDone = await api.updateByValue('Task', 'Tasks', settled, () => ({ status: 'DONE' }), 'status: { in: [TODO, IN_PROGRESS] }');

  // Open freshness tasks nobody holds go to the call assignee; a task someone was given stays theirs.
  const done = new Set(settled.map((t) => t.id));
  const unassigned = assigneeId ? open.filter((t) => t.assigneeId === null && !done.has(t.id)) : [];
  const tasksAssigned = await api.updateByValue(
    'Task',
    'Tasks',
    unassigned.map((t) => ({ id: t.id, value: assigneeId })),
    (value) => ({ assigneeId: value }),
    'assigneeId: { is: NULL }',
  );

  // Each listing moved is reported as an event in this run (crm.listing.unconfirmed / withdrawn), last, so no
  // task write waits on the events; events that cannot be written are counted in the summary.
  const events = await emitFromJob(api, [...listingsAged('unconfirmed', unconfirmed, now), ...listingsAged('withdrawn', withdrawn, now)]);

  const summary = {
    read: { members: members.length, assigned: assigneeId !== null, staleListings: listings.length, openFreshnessTasks: open.length },
    written: { tasks: tasksCreated, taskTargets: targetsCreated, unconfirmed: unconfirmed.length, withdrawn: withdrawn.length, events: events.emitted, eventsFailed: events.failed, tasksDone, kindsBackfilled, tasksAssigned },
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.listingFreshness,
  name: 'listing-freshness',
  description: 'Daily: unconfirm, escalate and withdraw listings by how long ago they were last confirmed',
  timeoutSeconds: 120,
  handler: tracked(crm, 'listingFreshness', handler),
  // 06:00 worker local time: the desktop's own clock, so the call tasks are there in the morning.
  cronTriggerSettings: { pattern: '0 6 * * *' },
});
