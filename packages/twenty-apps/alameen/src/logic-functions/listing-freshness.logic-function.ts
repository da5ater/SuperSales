import { defineLogicFunction } from 'twenty-sdk/define';

import { LOGIC_FUNCTION, uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { freshnessStep, staleBefore, type FreshnessStep, type ListingStatus } from 'src/jobs/freshness';

type Listing = { id: string; name: string | null; status: ListingStatus; lastConfirmedAt: string; ownerId: string | null };

const CALL = { key: 'call', title: 'اتصل بالمالك وأكد العرض' };
const ESCALATION = { key: 'escalation', title: 'العرض لسه مش متأكد: اتصل تاني' };

// A task's id comes from its listing, its kind and the confirmation it follows up, so "find before
// create" is a lookup by id: a rerun, or a run after a crash between creating a task and its targets,
// finds what exists (deleted by a user or not) and creates only what is missing. Confirming the listing
// starts a new period, and the next stale period gets new tasks.
const taskId = (listing: Listing, kind: string) =>
  uid(`freshness.${kind}.${listing.id}.${new Date(listing.lastConfirmedAt).toISOString()}`);

// Daily: sale listings unconfirmed for 30 days get a call task and turn UNCONFIRMED; 7 days later an
// escalation task; 14 days after unconfirmed they are WITHDRAWN. Rent listings are never touched.
const handler = async () => {
  const started = Date.now();
  const now = new Date(started);
  const api = createApi();

  const listings = await api.readAll<Listing>(
    'listings',
    'id name status lastConfirmedAt ownerId',
    `{ dealType: { eq: SALE }, status: { in: [AVAILABLE, UNCONFIRMED] }, lastConfirmedAt: { lt: "${staleBefore(now).toISOString()}" } }`,
  );

  const candidateIds = listings.flatMap((l) => [taskId(l, CALL.key), taskId(l, ESCALATION.key)]);
  const withDeleted = '{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }';
  const existing = candidateIds.length
    ? await api.readAll<{ id: string; deletedAt: string | null }>('tasks', 'id deletedAt', `{ id: { in: ${JSON.stringify(candidateIds)} }, and: [${withDeleted}] }`)
    : [];
  const existingTasks = new Set(existing.map((t) => t.id));
  const deletedTasks = new Set(existing.filter((t) => t.deletedAt).map((t) => t.id));

  const steps = listings.map((listing) => ({
    listing,
    step: freshnessStep(
      { status: listing.status, lastConfirmedAt: new Date(listing.lastConfirmedAt), hasEscalationTask: existingTasks.has(taskId(listing, ESCALATION.key)) },
      now,
    ),
  }));

  // Ensure each wanted task and its targets (the listing, and the owner when there is one), then statuses.
  const wanted = steps.flatMap(({ listing, step }) =>
    step === 'unconfirm' ? [{ listing, kind: CALL }] : step === 'escalate' ? [{ listing, kind: ESCALATION }] : [],
  );
  const tasks = wanted.map(({ listing, kind }) => ({
    id: taskId(listing, kind.key),
    title: `${kind.title}: ${listing.name ?? ''}`.trim(),
    status: 'TODO',
    dueAt: now.toISOString(),
  }));
  // A task a user deleted stays deleted and gets no targets back.
  const targets = wanted.flatMap(({ listing, kind }) => {
    const task = taskId(listing, kind.key);
    if (deletedTasks.has(task)) return [];
    return [
      { id: uid(`${task}.listing`), taskId: task, targetListingId: listing.id },
      ...(listing.ownerId ? [{ id: uid(`${task}.owner`), taskId: task, targetPersonId: listing.ownerId }] : []),
    ];
  });
  const existingTargets = new Set(
    targets.length
      ? (await api.readAll<{ id: string }>('taskTargets', 'id', `{ id: { in: ${JSON.stringify(targets.map((t) => t.id))} }, and: [${withDeleted}] }`)).map((t) => t.id)
      : [],
  );
  const newTasks = tasks.filter((t) => !existingTasks.has(t.id));
  const newTargets = targets.filter((t) => !existingTargets.has(t.id));
  if (newTasks.length) await api.gql(`mutation($data: [TaskCreateInput!]!) { createTasks(data: $data) { id } }`, { data: newTasks });
  if (newTargets.length) await api.gql(`mutation($data: [TaskTargetCreateInput!]!) { createTaskTargets(data: $data) { id } }`, { data: newTargets });

  const ids = (step: FreshnessStep) => steps.filter((s) => s.step === step).map((s) => ({ id: s.listing.id, value: true }));
  // The status guard in the filter keeps a change a user made since the read.
  const unconfirmed = await api.updateByValue('Listing', 'Listings', ids('unconfirm'), () => ({ status: 'UNCONFIRMED' }), 'status: { eq: AVAILABLE }');
  const withdrawn = await api.updateByValue('Listing', 'Listings', ids('withdraw'), () => ({ status: 'WITHDRAWN' }), 'status: { eq: UNCONFIRMED }');

  const summary = {
    read: { staleListings: listings.length },
    written: { tasks: newTasks.length, taskTargets: newTargets.length, unconfirmed, withdrawn },
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.listingFreshness,
  name: 'listing-freshness',
  description: 'Daily: unconfirm, escalate and withdraw sale listings by the age of their last confirmation',
  timeoutSeconds: 120,
  handler,
  // 04:00 UTC is 06:00 in Cairo, so the call tasks are there in the morning.
  cronTriggerSettings: { pattern: '0 4 * * *' },
});
