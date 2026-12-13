import { type JobSpec } from 'src/command-center/contract';

// شغال دلوقتي's rules, pure and shared by the route and the widget: which runs are listed, what a card says, and
// when it shows red. The I/O is in io.ts.

// A run that failed or was stopped stays listed this long after it ended, so a person sees why it is gone.
export const ENDED_SHOWN_MS = 10 * 60_000;
// The heartbeat of a run whose job no module declares any more.
const UNKNOWN_HEARTBEAT_SECONDS = 60;

export type RunRow = {
  id: string;
  name: string | null;
  module: string | null;
  jobKey: string | null;
  status: 'RUNNING' | 'DONE' | 'FAILED' | 'STOPPED';
  step: string | null;
  progress: number | null;
  startedAt: string | null;
  heartbeatAt: string | null;
  finishedAt: string | null;
  stopRequestedAt: string | null;
  stopRequestedBy: string | null;
  error: string | null;
};

// A row with its job's spec: what the widget draws.
export type RunCard = RunRow & { label: string; stop: boolean; heartbeatSeconds: number };

const time = (iso: string | null) => (iso ? Date.parse(iso) : Number.NaN);

// Every RUNNING run, and FAILED or STOPPED ones that ended in the last ENDED_SHOWN_MS.
export const isListed = (row: Pick<RunRow, 'status' | 'finishedAt'>, now: number) =>
  row.status === 'RUNNING' || ((row.status === 'FAILED' || row.status === 'STOPPED') && now - time(row.finishedAt) <= ENDED_SHOWN_MS);

// A run of a job no module declares (an old row, a renamed job) is still shown, under its own name, never hidden.
export const toCard = (row: RunRow, spec: JobSpec | null): RunCard => ({
  ...row,
  label: spec?.label ?? (row.name?.trim() || row.jobKey || 'شغلانة مش معروفة'),
  stop: spec?.stop ?? false,
  heartbeatSeconds: spec?.heartbeatSeconds ?? UNKNOWN_HEARTBEAT_SECONDS,
});

// Running ones first, the last started on top; then the ended ones, the last ended on top.
export const orderCards = (cards: readonly RunCard[]): RunCard[] =>
  [...cards].sort(
    (a, b) =>
      Number(b.status === 'RUNNING') - Number(a.status === 'RUNNING') ||
      (a.status === 'RUNNING' ? time(b.startedAt) - time(a.startedAt) : time(b.finishedAt) - time(a.finishedAt)) ||
      a.id.localeCompare(b.id),
  );

export const heartbeatAgeSeconds = (card: Pick<RunRow, 'heartbeatAt'>, now: number) => Math.max(0, Math.floor((now - time(card.heartbeatAt)) / 1000));

// dead: RUNNING with no beat for twice its heartbeat (the process died or hangs, "مش بيرد").
export type CardState = 'running' | 'stopping' | 'dead' | 'failed' | 'stopped';

export const cardState = (card: RunCard, now: number): CardState => {
  if (card.status === 'FAILED') return 'failed';
  if (card.status !== 'RUNNING') return 'stopped';
  if (!card.heartbeatAt || heartbeatAgeSeconds(card, now) > 2 * card.heartbeatSeconds) return 'dead';
  return card.stopRequestedAt ? 'stopping' : 'running';
};

// The stop button: a job that stops between its units, still running, and not asked yet.
export const canStop = (card: RunCard) => card.stop && card.status === 'RUNNING' && !card.stopRequestedAt;

// "12 ثانية", "3 دقايق", "2 ساعة".
export const ageText = (seconds: number) =>
  seconds < 120 ? `${seconds} ثانية` : seconds < 7200 ? `${Math.floor(seconds / 60)} دقيقة` : `${Math.floor(seconds / 3600)} ساعة`;
