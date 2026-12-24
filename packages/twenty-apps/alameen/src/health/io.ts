import { randomUUID } from 'node:crypto';

import { type Api, type ModuleContract } from 'src/command-center/contract';
import { switchId } from 'src/command-center/jobs';
import { allHealth, type ModuleHealth, type SwitchRow } from 'src/health/health';
import { WITH_DELETED } from 'src/jobs/api';
import { type RunRow } from 'src/running/now';
import { JOB_RUN, OPS_SWITCH } from 'src/ids';
import { type ViewerAccess } from 'src/roles/viewer';
import { type StopAnswer } from 'src/running/io';

// صحة الأقسام's I/O: read every module's health jobs and switches, and flip one switch. The rules are pure, in
// health.ts.

const RUN_FIELDS = 'id name module jobKey status step progress runId startedAt heartbeatAt finishedAt lastSuccessAt stopRequestedAt stopRequestedBy error';
const SWITCH_FIELDS = 'id off changedAt changedBy version';
const DUPLICATE = 'A duplicate entry was detected';

export const readHealth = async (api: Api, modules: readonly ModuleContract[], now: Date): Promise<ModuleHealth[]> => {
  const jobKeys = modules.flatMap((module) => Object.keys(module.health.jobs).map((key) => `${module.id}.${key}`));
  const switchIds = modules.flatMap((module) => Object.keys(module.switches).map((key) => switchId(module.id, key)));
  const [rows, switchRows] = await Promise.all([
    api.readWhereIn<RunRow>('jobRuns', RUN_FIELDS, 'jobKey', jobKeys),
    api.readWhereIn<SwitchRow>('opsSwitches', SWITCH_FIELDS, 'id', switchIds),
  ]);
  return allHealth(modules, rows, switchRows, now.getTime());
};

export type SwitchRequest = { module: string; key: string; off: boolean; version: string | null };

const CHANGED: StopAnswer = { ok: false, reason: 'حد غيّر المفتاح ده قبلك، بص عليه تاني' };

// Flips one switch, only if it is still the version the person saw (null for one never flipped; Twenty reads an
// empty TEXT back as null, so null and '' are one). The row is made on the first flip; one someone trashed is
// restored first, and an update that touches no row is refused. Off also asks every RUNNING run of its jobs that
// stop between their units to stop now, named by the switch; the other jobs finish the run they are in, and the
// next one is refused (src/running/track.ts).
// A flip writes the switch row and stop requests on running jobRuns with the caller's own role, so the role must
// update both (restoring a trashed row also needs soft delete, which only the Admin holds; a seat reads only).
export const mayFlip = (viewer: ViewerAccess) => viewer.canUpdate(OPS_SWITCH.object) && viewer.canUpdate(JOB_RUN.object);
export const NOT_ALLOWED = 'المفاتيح دي لصاحب الحساب بس';

export const setSwitch = async (
  api: Api,
  modules: readonly ModuleContract[],
  { module: moduleId, key, off, version }: SwitchRequest,
  by: string,
  now: Date,
): Promise<StopAnswer> => {
  const module = modules.find((m) => m.id === moduleId);
  const spec = module && Object.prototype.hasOwnProperty.call(module.switches, key) ? module.switches[key] : undefined;
  if (!module || !spec) return { ok: false, reason: 'المفتاح ده مش موجود' };
  const id = switchId(module.id, key);
  const [row] = await api.readAll<SwitchRow & { deletedAt: string | null }>('opsSwitches', `${SWITCH_FIELDS} deletedAt`, `{ id: { eq: "${id}" }, ${WITH_DELETED} }`);
  // A trashed row reads as never flipped, the way the widget saw it.
  if (((row && !row.deletedAt ? row.version : null) || null) !== (version || null)) return CHANGED;

  const data = { name: spec.label, module: module.id, switchKey: `${module.id}.${key}`, off, changedAt: now.toISOString(), changedBy: by, version: randomUUID() };
  if (!row) {
    try {
      await api.createMany('OpsSwitch', 'OpsSwitches', [{ id, ...data }]);
    } catch (error) {
      if (String(error).includes(DUPLICATE)) return CHANGED;
      throw error;
    }
  } else {
    if (row.deletedAt) await api.gql('mutation($id: UUID!) { restoreOpsSwitches(filter: { id: { eq: $id } }) { id } }', { id });
    const guard = row.version ? `version: { eq: ${JSON.stringify(row.version)} }` : 'version: { is: NULL }';
    const result = await api.gql<{ updateOpsSwitches: { id: string }[] }>(
      `mutation($data: OpsSwitchUpdateInput!) { updateOpsSwitches(filter: { id: { eq: "${id}" }, ${guard} }, data: $data) { id } }`,
      { data },
    );
    if (!result.updateOpsSwitches.length) return CHANGED;
  }

  const stoppable = spec.jobs.filter((job) => module.jobs[job]?.stop).map((job) => `${module.id}.${job}`);
  if (!off || !stoppable.length) return { ok: true };
  try {
    await api.gql(
      `mutation($data: JobRunUpdateInput!) { updateJobRuns(filter: { jobKey: { in: ${JSON.stringify(stoppable)} }, status: { eq: RUNNING }, stopRequestedAt: { is: NULL } }, data: $data) { id } }`,
      { data: { stopRequestedAt: now.toISOString(), stopRequestedBy: `مفتاح: ${spec.label}` } },
    );
  } catch (error) {
    return { ok: false, reason: `المفتاح اتقفل، بس مقدرتش أوقف اللي شغال دلوقتي: ${error instanceof Error ? error.message : String(error)}` };
  }
  return { ok: true };
};
