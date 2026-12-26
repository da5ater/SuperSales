import { type Enrollment } from 'src/scripts/comparison';

export const sourceFields = ['type', 'area', 'status', 'effort', 'idea_from', 'tested_on', 'result', 'keep_rule', 'drop_rule', 'check_after', 'evidence_channels', 'rules_status'] as const;
export const editFields = ['owner', 'sourceChannel', 'hypothesis', 'eligibility', 'guardrails', 'startsOn', 'endsOn', 'check_after', 'keep_rule', 'drop_rule', 'script'] as const;
export type Source = Partial<Record<typeof sourceFields[number], string>>;
export type Details = Record<typeof editFields[number], string>;
type Approval = { versionId: string; approvedAt: string; sourceRevision: string; selected: Source; fields: Details };
export type Draft = {
  variableId: string;
  study?: Enrollment[];
  key: string;
  revision: string;
  selected: Source;
  sourceRevision: string;
  fields: Details;
  conflicts: (keyof Details & keyof Source)[];
  approved: Approval | null;
  paused: boolean;
  history: Approval[];
  sources: { sourceRevision: string; selected: Source }[];
};
export type Action =
  | { action: 'list' }
  | { action: 'import'; key: string; selected: Source; revision: string | null }
  | { action: 'save'; key: string; fields: Details; revision: string }
  | { action: 'approve' | 'pause'; key: string; revision: string };
export type Reply = { ok: false } | { ok: true; drafts: Draft[] };

export const validKey = (key: string) => typeof key === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(key);
export const dayField = (name: string) => ['startsOn', 'endsOn', 'check_after'].includes(name);
const validDay = (value: string) => /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
const validValue = (value: unknown): value is string => typeof value === 'string' && value.length <= 1000 && value.trim().length > 0;
export const validDetails = (fields: Details) =>
  fields && Object.keys(fields).length === editFields.length && editFields.every((name) => validValue(fields[name]) && (!dayField(name) || validDay(fields[name])))
  && fields.startsOn <= fields.endsOn && fields.startsOn <= fields.check_after;
export const validSelection = (values: Source) => values && Object.keys(values).length > 0 && Object.keys(values).every((key) =>
  sourceFields.some((field) => field === key && validValue(values[field]) && !/[\r\n]/.test(values[field]) && (field !== 'check_after' || validDay(values[field]))));

export const mergeSelection = (selected: Source, previous?: Draft) => {
  const fields = previous ? { ...previous.fields } : {
    owner: '', sourceChannel: '', hypothesis: '', eligibility: '', guardrails: '', startsOn: '', endsOn: '', check_after: '', keep_rule: '', drop_rule: '', script: '',
  };
  const conflicts = new Set(previous?.conflicts);
  for (const key of ['keep_rule', 'drop_rule', 'check_after'] as const) {
    const incoming = selected[key];
    if (!incoming || previous?.selected[key] === incoming) continue;
    if (fields[key] && fields[key] !== previous?.selected[key] && fields[key] !== incoming) conflicts.add(key);
    else {
      fields[key] = incoming;
      conflicts.delete(key);
    }
  }
  return { fields, conflicts: [...conflicts] };
};
