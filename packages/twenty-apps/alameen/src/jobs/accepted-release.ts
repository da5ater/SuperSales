import { RELEASE_PLAN, uid } from 'src/ids';
import { type createApi, isPermissionDenied, WITH_DELETED } from 'src/jobs/api';
import { MAX_TARGET, type MonthlyTarget } from 'src/jobs/monthly-target';
import { type Assumptions, type ReelCohort, releaseDefaults, releasePlan } from 'src/jobs/release-plan';
import { type ViewerAccess } from 'src/roles/viewer';
import { textRevision } from 'src/vivia/update-guards';

export type AcceptedRelease = {
  month: string;
  day: number;
  mode: 'cash' | 'deals';
  target: number;
  gap: number;
  draft: Assumptions;
  cohort?: ReelCohort;
};
export type ReleaseState = { accepted: AcceptedRelease | null; canAccept: boolean; revision: string; trashed?: boolean };
export type ReleaseChange = { acceptRelease: AcceptedRelease; revision: string };

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'createMany' | 'updateByValueIds'>;
type Row = { version: string | null; deletedAt?: string | null };
// The SDK stubs the default name identifier inside bundled logic functions.
const fields = ['ff7b0a8c-56b6-575b-8462-596e82f2407f', RELEASE_PLAN.field.version];
const cohortKeys: (keyof ReelCohort)[] = ['source', 'start', 'end', 'through', 'deals', 'held', 'qualified', 'viewers', 'releases'];
const bounded = (values: Record<string, string>, keys: string[]) =>
  values && typeof values === 'object' && !Array.isArray(values) && Object.keys(values).length === keys.length
  && keys.every((key) => typeof values[key] === 'string' && values[key].length <= (key === 'source' ? 240 : 48));

const validateAcceptedRelease = (report: MonthlyTarget, value: AcceptedRelease): AcceptedRelease | null => {
  if (!value || value.month !== report.month || !Number.isInteger(value.day) || value.day < 1 || value.day > report.day
    || !['cash', 'deals'].includes(value.mode) || !Number.isFinite(value.target) || value.target <= 0 || value.target > MAX_TARGET
    || !Number.isFinite(value.gap) || value.gap < 0 || value.gap > value.target
    || (value.mode === 'deals' && (!Number.isInteger(value.target) || !Number.isInteger(value.gap)))
    || !bounded(value.draft, Object.keys(releaseDefaults(report)))
    || (value.cohort !== undefined && !bounded(value.cohort, cohortKeys))) return null;
  const { month, day, mode, target, gap, draft, cohort } = value;
  const plan = releasePlan({ ...report, target, day, worksheet: { ...report.worksheet, gap, mode } }, draft, cohort);
  if (plan.evidence.state === 'invalid' || (plan.status !== 'ready' && plan.status !== 'covered')) return null;
  return { month, day, mode, target, gap, draft, ...(cohort && { cohort }) };
};

const readRow = async (api: Api, id: string, includeTrash = false) =>
  (await api.readAll<Row>('releasePlans', includeTrash ? 'version deletedAt' : 'version',
    `{ id: { eq: "${id}" } ${includeTrash ? WITH_DELETED : ''} }`))[0];

const parse = (report: MonthlyTarget, row?: Row): AcceptedRelease | null => {
  if (!row?.version) return null;
  try {
    return validateAcceptedRelease(report, JSON.parse(row.version));
  } catch {
    return null;
  }
};

const revision = (row?: Row) => row ? uid('releasePlan.version.' + row.version) : '';
const hidden: ReleaseState = { accepted: null, canAccept: false, revision: '' };

export const monthlyRelease = async (api: Api, viewer: ViewerAccess, report: MonthlyTarget, change?: ReleaseChange): Promise<ReleaseState | null> => {
  const { object } = RELEASE_PLAN;
  if (!viewer.canRead(object) || !fields.every((field) => viewer.canReadField(object, field))) return change ? null : hidden;
  const canAccept = fields.every((field) => viewer.canUpdateField(object, field));
  if (change && !canAccept) return null;
  const id = uid('releasePlan.' + report.month);
  try {
    const row = await readRow(api, id, viewer.canSoftDelete?.(object));
    if (row?.deletedAt) return change ? null : { ...hidden, trashed: true };
    if (row?.version && row.version.length > 8192) return change ? null : hidden;
    if (!change) return { accepted: parse(report, row), canAccept, revision: revision(row) };
    if (change.revision !== revision(row)) return null;
    const accepted = validateAcceptedRelease(report, change.acceptRelease);
    if (!accepted || accepted.day !== report.day || accepted.target !== report.target
      || accepted.mode !== report.worksheet.mode || accepted.gap !== report.worksheet.gap) return null;
    const version = JSON.stringify(accepted);
    const data = { name: report.month, version };
    if (row) {
      const written = await api.updateByValueIds('ReleasePlan', 'ReleasePlans', [{ id, value: data }], (value) => value, textRevision('version', row.version));
      if (!written.includes(id)) return null;
    } else if (await api.createMany('ReleasePlan', 'ReleasePlans', [{ id, ...data }]) !== 1) return null;
    const saved = await readRow(api, id);
    return saved?.version === version ? { accepted, canAccept, revision: revision(saved) } : null;
  } catch (error) {
    if (change && String(error).includes('A duplicate entry was detected')) return null;
    if (isPermissionDenied(error)) return change ? null : hidden;
    throw error;
  }
};
