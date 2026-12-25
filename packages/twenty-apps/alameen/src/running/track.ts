import { randomUUID } from 'node:crypto';

import { type Api, type ModuleContract } from 'src/command-center/contract';
import { type SwitchRef, switchesCovering } from 'src/command-center/jobs';
import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { type RunRow } from 'src/running/now';

// The tracker behind شغال دلوقتي: a logic function built with trackedFunction() keeps one jobRun row current while it runs
// (start, a beat every heartbeatSeconds, its step lines, how it ended) and learns from each write whether someone
// asked it to stop. A job stops only where it looks: between its units of work it reads `run.stopRequested` or
// calls `run.throwIfStopped()`. Scheduled jobs keep running when a tracking write fails.

// What a job sees of its own run.
export type Run = {
  readonly runId?: string;
  // The Arabic line of what it is doing now and, when it knows, how far it is (0..100). At most one write every
  // STEP_INTERVAL_MS; the last one is always written.
  step: (text: string, progress?: number | null) => void;
  // True once someone pressed أوقف on this run. Reading true counts as the job stopping for it.
  readonly stopRequested: boolean;
  throwIfStopped: () => void;
};

// The run of a job that is not tracked (a hidden lane, a per-edit trigger run, a test).
export const NO_RUN: Run = { step: () => {}, stopRequested: false, throwIfStopped: () => {} };

// Thrown by throwIfStopped; the tracker ends the run STOPPED and the function returns { stopped: true }.
export class JobStopped extends Error {
  constructor() {
    super('stopped on request');
  }
}

export type TrackedJob = { ref: string; module: string; label: string; heartbeatSeconds: number };
export type RunStatus = 'RUNNING' | 'DONE' | 'FAILED' | 'STOPPED';

// Every jobRun write is an event every open اليوم tab hears, so a run writes at most once per interval: steps at
// most every STEP_INTERVAL_MS, and a beat only when nothing was written for heartbeatSeconds.
const STEP_INTERVAL_MS = 2000;
const ERROR_LENGTH = 500;
// api.gql has no timeout of its own: the job waits this long at most for its run's writes to land.
const END_WRITE_TIMEOUT_MS = 5000;

// One row per job, so a nightly job never piles up rows; a per-record trigger keeps one per record it ran on.
export const jobRunId = (ref: string, scope: string | null) => uid(`jobRun.${ref}${scope ? `.${scope}` : ''}`);

// The row a run starts with; it replaces whatever the job's last run left.
export const startRow = (job: TrackedJob, scope: string | null, now: Date) => ({
  id: jobRunId(job.ref, scope),
  name: job.label,
  module: job.module,
  jobKey: job.ref,
  status: 'RUNNING' as RunStatus,
  step: null,
  progress: null,
  runId: randomUUID(),
  startedAt: now.toISOString(),
  heartbeatAt: now.toISOString(),
  finishedAt: null,
  stopRequestedAt: null,
  stopRequestedBy: null,
  error: null,
});

export const clampProgress = (progress: number | null | undefined): number | null =>
  progress === null || progress === undefined || !Number.isFinite(progress) ? null : Math.round(Math.min(100, Math.max(0, progress)));

// How a run ended: STOPPED only when the job itself saw the stop (it read stopRequested or threw JobStopped); a job
// that finished before looking is DONE.
export const endStatus = (ended: { error: unknown } | 'returned', stopSeen: boolean): { status: Exclude<RunStatus, 'RUNNING'>; error: string | null } => {
  if (ended === 'returned') return { status: stopSeen ? 'STOPPED' : 'DONE', error: null };
  if (ended.error instanceof JobStopped) return { status: 'STOPPED', error: null };
  const message = ended.error instanceof Error ? ended.error.message : String(ended.error);
  return { status: 'FAILED', error: message.slice(0, ERROR_LENGTH) || 'وقع من غير سبب' };
};

type TrackApi = Pick<Api, 'gql' | 'createMany'>;
const DUPLICATE = 'A duplicate entry was detected';

type PreviousRun = Pick<RunRow, 'runId' | 'status' | 'finishedAt' | 'lastSuccessAt'>;
export class JobRunConflict extends Error {}

const replaceRun = async (api: TrackApi, row: ReturnType<typeof startRow>, jobRun: PreviousRun) => {
  const { id, ...data } = row;
  // Upgraded rows can still have only finishedAt. Copy it in the same guarded
  // write that replaces the old run, never in a later migration over a newer run.
  const carry = jobRun.status === 'DONE' && jobRun.finishedAt && !jobRun.lastSuccessAt;
  const guard = jobRun.runId ? 'runId: { eq: $previous }' : 'runId: { is: NULL }';
  const result = await api.gql<{ updateJobRuns: { id: string }[] }>(
    `mutation($id: UUID!, $data: JobRunUpdateInput!${jobRun.runId ? ', $previous: UUID!' : ''}) {
      updateJobRuns(filter: { id: { eq: $id }, ${guard} ${carry ? ', status: { eq: DONE }, lastSuccessAt: { is: NULL }' : ''} }, data: $data) { id } }`,
    { id, previous: jobRun.runId, data: carry ? { ...data, lastSuccessAt: jobRun.finishedAt } : data },
  );
  if (!result.updateJobRuns.length) throw new JobRunConflict(`jobRun ${id} was not there to overwrite`);
};

const claimRetry = async (api: TrackApi, row: ReturnType<typeof startRow>, previous: PreviousRun | null) => {
  if (previous) return replaceRun(api, row, previous);
  try {
    const created = await api.createMany('JobRun', 'JobRuns', [row]);
    if (created !== 1) throw new JobRunConflict();
  } catch (error) {
    if (String(error).includes(DUPLICATE)) throw new JobRunConflict();
    throw error;
  }
};

// Writes the start row under its fixed id. A row already there (the last run) is restored from the trash, in case
// someone deleted it, then overwritten; an overwrite that touches no row fails.
const upsert = async (api: TrackApi, row: ReturnType<typeof startRow>) => {
  try {
    await api.createMany('JobRun', 'JobRuns', [row]);
  } catch (error) {
    if (!String(error).includes(DUPLICATE)) throw error;
    const { id } = row;
    await api.gql('mutation($id: UUID!) { restoreJobRuns(filter: { id: { eq: $id } }) { id } }', { id });
    const { jobRun } = await api.gql<{ jobRun: { runId: string | null; status: RunStatus; startedAt: string | null; finishedAt: string | null; lastSuccessAt: string | null } | null }>(
      'query($id: UUID!) { jobRun(filter: { id: { eq: $id } }) { runId status startedAt finishedAt lastSuccessAt } }', { id },
    );
    if (!jobRun) throw new Error(`jobRun ${id} was not there to read`);
    if (jobRun.startedAt && Date.parse(jobRun.startedAt) > Date.parse(row.startedAt)) return;
    await replaceRun(api, row, jobRun);
  }
};

// Runs `work` as one tracked run of `job`. The clock is a parameter for the tests.
export const runTracked = async <R>(
  api: TrackApi,
  job: TrackedJob,
  scope: string | null,
  work: (run: Run) => Promise<R>,
  clock: () => Date = () => new Date(),
  retryAfter?: PreviousRun | null,
): Promise<R | { stopped: true }> => {
  const row = startRow(job, scope, clock());
  let writes: Promise<void> = Promise.resolve();
  let stopRequestedAt: string | null = null;
  let stopSeen = false;
  const shown: { step: string | null; progress: number | null } = { step: null, progress: null };
  let lastStepAt = 0;
  let stepTimer: ReturnType<typeof setTimeout> | undefined;
  // Set once the job returned or threw: a step or beat after that would re-arm a timer that outlives the run.
  let finished = false;

  // One write at a time, in order, so the end is the last thing written; a failure is logged, never thrown.
  const queue = (what: string, write: () => Promise<void>) => {
    writes = writes.then(write).catch((error: unknown) => {
      console.error(`jobRun ${job.ref}: could not ${what}: ${error instanceof Error ? error.message : String(error)}`);
    });
    return writes;
  };
  // Guarded on this run's runId: once a newer run of the job has taken the row, this one writes nothing.
  const update = (what: string, data: Record<string, unknown>) =>
    queue(what, async () => {
      const result = await api.gql<{ updateJobRuns: { id: string; stopRequestedAt: string | null }[] }>(
        `mutation($data: JobRunUpdateInput!) { updateJobRuns(filter: { id: { eq: "${row.id}" }, runId: { eq: "${row.runId}" } }, data: $data) { id stopRequestedAt } }`,
        { data },
      );
      stopRequestedAt = result.updateJobRuns[0]?.stopRequestedAt ?? stopRequestedAt;
    });
  // Every write carries heartbeatAt, so a step is a beat too and the next beat waits a full interval after it.
  let beatTimer: ReturnType<typeof setTimeout> | undefined;
  const beatLater = () => {
    clearTimeout(beatTimer);
    if (finished) return;
    // A step waiting for its turn is about to write, and it re-arms the beat.
    beatTimer = setTimeout(() => stepTimer || write('beat', {}), job.heartbeatSeconds * 1000);
  };
  const write = (what: string, data: Record<string, unknown>) => {
    beatLater();
    void update(what, { ...data, heartbeatAt: clock().toISOString() });
  };
  const writeStep = () => {
    stepTimer = undefined;
    lastStepAt = Date.now();
    write('write a step', { ...shown });
  };

  const run: Run = {
    runId: row.runId,
    step: (text, progress) => {
      if (finished) return;
      shown.step = text;
      shown.progress = clampProgress(progress);
      if (stepTimer) return;
      const wait = lastStepAt + STEP_INTERVAL_MS - Date.now();
      if (wait <= 0) writeStep();
      else stepTimer = setTimeout(writeStep, wait);
    },
    get stopRequested() {
      if (stopRequestedAt) stopSeen = true;
      return stopRequestedAt !== null;
    },
    throwIfStopped: () => {
      if (run.stopRequested) throw new JobStopped();
    },
  };

  if (retryAfter === undefined) void queue('start', () => upsert(api, row));
  else await claimRetry(api, row, retryAfter);
  beatLater();
  let ended: { error: unknown } | 'returned' = 'returned';
  let result: R | { stopped: true } = { stopped: true };
  try {
    result = await work(run);
  } catch (error) {
    ended = { error };
  } finally {
    finished = true;
    clearTimeout(beatTimer);
    clearTimeout(stepTimer);
  }
  const { status, error } = endStatus(ended, stopSeen);
  const now = clock().toISOString();
  // A write that never answers must not hold the job's own result: past the timeout the row stays RUNNING, stops
  // beating and shows dead, which is what it is to the lane.
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timedOut = await Promise.race([
    update('end the run', { status, finishedAt: now, heartbeatAt: now, ...(status === 'DONE' ? { lastSuccessAt: now } : {}), ...shown, error }).then(() => false),
    new Promise<true>((resolve) => {
      timeout = setTimeout(() => resolve(true), END_WRITE_TIMEOUT_MS);
    }),
  ]);
  clearTimeout(timeout);
  if (timedOut) console.error(`jobRun ${job.ref}: its writes did not answer in ${END_WRITE_TIMEOUT_MS} ms; the job returns without them`);
  if (status === 'FAILED') throw (ended as { error: unknown }).error;
  return result;
};

// Which job each tracked handler runs as, so manifest.spec can check every shown job's function is built by
// trackedFunction under its own job (src/command-center/jobs.ts untrackedJobs).
const TRACKED_HANDLERS = new WeakMap<object, string>();
export const trackedJobOf = (handler: unknown): string | null =>
  (typeof handler === 'function' && TRACKED_HANDLERS.get(handler)) || null;

// Which switch, if any, keeps a job off: the switches covering it are read in one query on every call. A read that
// fails throws, so the function fails visibly: a kill switch that let the job run when it could not be read would
// not be one.
export const offSwitch = async (api: Pick<Api, 'readAll'>, switches: readonly SwitchRef[]): Promise<SwitchRef | null> => {
  const rows = await api.readAll<{ id: string; off: boolean | null }>('opsSwitches', 'id off', `{ id: { in: ${JSON.stringify(switches.map((s) => s.id))} } }`);
  const off = new Set(rows.filter((row) => row.off === true).map((row) => row.id));
  return switches.find((s) => off.has(s.id)) ?? null;
};

// A logic function's identity and handler as job `key` of `module`, to spread into defineLogicFunction: the
// universalIdentifier comes from the job's contract, so a function cannot be tracked as another job's. A hidden
// job, or a call `only` turns away (a nightly function's per-edit trigger runs), runs untracked. `scope` names the
// record of a per-record trigger. A job a switch covers (the module's `switches`) is refused on every call while
// that switch is off, hidden or turned away or not: it returns { paused: 'module.switch' }, writes no jobRun, and
// `onPaused` puts back what the call's trigger left mid-state (a post's PUBLISHING).
export const trackedFunction = <M extends ModuleContract, P, R>(
  module: M,
  key: keyof M['jobs'] & string,
  handler: (payload: P, run: Run) => Promise<R>,
  {
    scope,
    only,
    onPaused,
    retryAfter,
  }: { retryAfter?: PreviousRun | null; scope?: (payload: P) => string | null | undefined; only?: (payload: P) => boolean; onPaused?: (payload: P) => Promise<void> } = {},
) => {
  const spec = module.jobs[key];
  const job: TrackedJob = { ref: `${module.id}.${key}`, module: module.id, label: spec.label, heartbeatSeconds: spec.heartbeatSeconds };
  if (!('function' in spec.runs)) throw new Error(`job ${job.ref} runs a process, not a logic function`);
  const switches = switchesCovering(module, key);
  const wrapped = async (payload: P): Promise<R | { stopped: true } | { paused: string }> => {
    const api = createApi();
    const off = switches.length ? await offSwitch(api, switches) : null;
    if (off) {
      console.log(JSON.stringify({ job: job.ref, paused: off.ref }));
      await onPaused?.(payload);
      return { paused: off.ref };
    }
    if (spec.lane === 'hidden' || (only && !only(payload))) return handler(payload, NO_RUN);
    return runTracked(api, job, scope?.(payload) ?? null, (run) => handler(payload, run), undefined, retryAfter);
  };
  TRACKED_HANDLERS.set(wrapped, job.ref);
  return { universalIdentifier: spec.runs.function, handler: wrapped };
};
