import { type ModuleContract } from 'src/command-center/contract';
import { switchId } from 'src/command-center/jobs';
import { cardState, type RunRow } from 'src/running/now';

// صحة الأقسام's rules, pure and shared by the route and the widget: how each module's health jobs and kill switches
// read. The I/O is in io.ts.

// ok: its last run finished within quietMinutes, or is running and beating. late: none did. failing: the last run
// FAILED, or is RUNNING and stopped beating (its process was killed). paused: a switch keeps it off. unknown: it
// never ran (the backup until the box reports it).
export type HealthState = 'ok' | 'late' | 'failing' | 'paused' | 'unknown';

export type SwitchRow = { id: string; off: boolean | null; changedAt: string | null; changedBy: string | null; version: string | null };

export type JobHealth = {
  key: string;
  label: string;
  quietMinutes: number;
  heartbeatSeconds: number;
  paused: boolean;
  // The job's latest run, across its rows: how it stands, its last beat and its error.
  lastRunId?: string | null;
  lastRunAt?: string | null;
  rowId?: string | null;
  lastSuccessAt?: string | null;
  lastStatus: RunRow['status'] | null;
  lastBeatAt: string | null;
  error: string | null;
  // When a run of it last finished, however it ended.
  lastFinishedAt: string | null;
  state: HealthState;
};

// `version` is what a flip must carry back (null for a switch never flipped).
export type SwitchHealth = { key: string; label: string; off: boolean; changedAt: string | null; changedBy: string | null; version: string | null };

export type ModuleHealth = { module: string; label: string; state: HealthState; jobs: JobHealth[]; switches: SwitchHealth[] };

const time = (iso: string | null) => (iso ? Date.parse(iso) : Number.NaN);
const latest = (...isos: (string | null)[]) => Math.max(...isos.map((iso) => time(iso)).map((at) => (Number.isNaN(at) ? -Infinity : at)));

export const jobState = (job: Omit<JobHealth, 'state'>, now: number): HealthState => {
  if (job.paused) return 'paused';
  if (!job.lastStatus) return 'unknown';
  if (job.lastStatus === 'FAILED') return 'failing';
  if (job.lastStatus === 'RUNNING') {
    const run = { status: job.lastStatus, heartbeatAt: job.lastBeatAt, heartbeatSeconds: job.heartbeatSeconds, stopRequestedAt: null };
    return cardState(run, now) === 'dead' ? 'failing' : 'ok';
  }
  return now - time(job.lastFinishedAt) <= job.quietMinutes * 60_000 ? 'ok' : 'late';
};

const WORST_FIRST: readonly HealthState[] = ['failing', 'late', 'unknown', 'ok'];

// The worst of its jobs, or paused when a switch keeps every one of them off. A module with switches and no health
// job (posts) reads paused while one is off, ok otherwise: nothing of it runs on a schedule to be late.
export const moduleState = (jobs: readonly Pick<JobHealth, 'state'>[], switches: readonly Pick<SwitchHealth, 'off'>[]): HealthState => {
  if (!jobs.length) return switches.some((s) => s.off) ? 'paused' : 'ok';
  const running = jobs.filter((job) => job.state !== 'paused');
  if (!running.length) return 'paused';
  return WORST_FIRST.find((state) => running.some((job) => job.state === state)) ?? 'ok';
};

// A module's health again at `now`: the widget's tick turns a quiet job late without asking the route.
export const restate = (health: ModuleHealth, now: number): ModuleHealth => {
  const jobs = health.jobs.map((job) => ({ ...job, state: jobState(job, now) }));
  return { ...health, jobs, state: moduleState(jobs, health.switches) };
};

// One module's card, or null for a module with no health job and no switch.
export const moduleHealth = (module: ModuleContract, rows: readonly RunRow[], switchRows: readonly SwitchRow[], now: number): ModuleHealth | null => {
  const switches = Object.entries(module.switches).map(([key, spec]): SwitchHealth => {
    const row = switchRows.find((r) => r.id === switchId(module.id, key));
    return { key, label: spec.label, off: row?.off === true, changedAt: row?.changedAt ?? null, changedBy: row?.changedBy ?? null, version: row?.version ?? null };
  });
  const offJobs = new Set(Object.entries(module.switches).flatMap(([key, spec]) => (switches.find((s) => s.key === key)?.off ? spec.jobs : [])));
  const jobs = Object.entries(module.health.jobs).map(([key, { quietMinutes }]): JobHealth => {
    const mine = rows.filter((row) => row.jobKey === `${module.id}.${key}`);
    const last = [...mine].sort((a, b) => latest(b.finishedAt, b.heartbeatAt, b.startedAt) - latest(a.finishedAt, a.heartbeatAt, a.startedAt))[0];
    const finished = Math.max(...mine.map((row) => time(row.finishedAt)).filter((at) => !Number.isNaN(at)));
    const success = Math.max(...mine.map((row) => latest(row.lastSuccessAt ?? null, row.status === 'DONE' ? row.finishedAt : null)));
    const facts = {
      rowId: last?.id ?? null,
      lastRunId: last?.runId || null,
      lastRunAt: last?.finishedAt ?? last?.heartbeatAt ?? last?.startedAt ?? null,
      lastSuccessAt: Number.isFinite(success) ? new Date(success).toISOString() : null,
      key,
      label: module.jobs[key]?.label ?? key,
      quietMinutes,
      heartbeatSeconds: module.jobs[key]?.heartbeatSeconds ?? 60,
      paused: offJobs.has(key),
      lastStatus: last?.status ?? null,
      lastBeatAt: last ? last.heartbeatAt ?? last.startedAt : null,
      error: last?.status === 'FAILED' ? last.error : null,
      lastFinishedAt: Number.isFinite(finished) ? new Date(finished).toISOString() : null,
    };
    return { ...facts, state: jobState(facts, now) };
  });
  if (!jobs.length && !switches.length) return null;
  return { module: module.id, label: module.label, state: moduleState(jobs, switches), jobs, switches };
};

export const allHealth = (modules: readonly ModuleContract[], rows: readonly RunRow[], switchRows: readonly SwitchRow[], now: number): ModuleHealth[] =>
  modules.flatMap((module) => moduleHealth(module, rows, switchRows, now) ?? []);
