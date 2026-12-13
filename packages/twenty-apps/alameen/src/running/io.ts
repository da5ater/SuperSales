import { type Api, type ModuleContract } from 'src/command-center/contract';
import { jobSpec } from 'src/command-center/jobs';
import { cardState, ENDED_SHOWN_MS, isListed, orderCards, type RunCard, type RunRow, toCard } from 'src/running/now';

// شغال دلوقتي's I/O: read the listed runs, and ask one run to stop. The rules are pure, in now.ts.

const FIELDS = 'id runId name module jobKey status step progress startedAt heartbeatAt finishedAt stopRequestedAt stopRequestedBy error';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const readRunning = async (api: Api, modules: readonly ModuleContract[], now: Date): Promise<RunCard[]> => {
  const cutoff = new Date(now.getTime() - ENDED_SHOWN_MS).toISOString();
  const rows = await api.readAll<RunRow>(
    'jobRuns',
    FIELDS,
    `{ or: [{ status: { eq: RUNNING } }, { and: [{ status: { in: [FAILED, STOPPED] } }, { finishedAt: { gte: "${cutoff}" } }] }] }`,
  );
  return orderCards(rows.filter((row) => isListed(row, now.getTime())).map((row) => toCard(row, row.jobKey ? jobSpec(modules, row.jobKey) : null)));
};

export type StopAnswer = { ok: true } | { ok: false; reason: string };

const ENDED: StopAnswer = { ok: false, reason: 'التشغيلة دي خلصت أو بدأت من جديد' };

// Asks this run, and only this one, to stop: the person saw run `runId`, so a run that ended or that
// a newer run replaced meanwhile is left alone (ok:false; the widget reloads). A second ask is ok and changes
// nothing. The job stops at its next check; the next scheduled tick runs as usual.
export const requestStop = async (
  api: Api,
  modules: readonly ModuleContract[],
  { id, runId }: { id: string; runId: string },
  by: string,
  now: Date,
): Promise<StopAnswer> => {
  if (!UUID.test(id) || !UUID.test(runId)) return { ok: false, reason: 'الطلب مش مظبوط' };
  const [row] = await api.readAll<RunRow>('jobRuns', FIELDS, `{ id: { eq: "${id}" } }`);
  if (!row?.runId || row.status !== 'RUNNING' || row.runId !== runId) return ENDED;
  const card = toCard(row, row.jobKey ? jobSpec(modules, row.jobKey) : null);
  if (!card.stop) return { ok: false, reason: 'الشغلانة دي مبتقفش في النص' };
  if (cardState(card, now.getTime()) === 'dead') return { ok: false, reason: 'التشغيلة دي مش بترد، محدش هيقرا طلب الوقوف' };
  if (row.stopRequestedAt) return { ok: true };
  const result = await api.gql<{ updateJobRuns: { id: string }[] }>(
    `mutation($data: JobRunUpdateInput!) { updateJobRuns(filter: { id: { eq: "${id}" }, runId: { eq: "${runId}" }, status: { eq: RUNNING } }, data: $data) { id } }`,
    { data: { stopRequestedAt: now.toISOString(), stopRequestedBy: by } },
  );
  return result.updateJobRuns.length ? { ok: true } : ENDED;
};
