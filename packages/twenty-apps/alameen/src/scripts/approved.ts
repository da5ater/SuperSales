import { randomUUID } from 'node:crypto';
import { validate } from 'uuid';

import { uid, VARIABLE } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { type ViewerAccess } from 'src/roles/viewer';
import { type Action, type Draft, mergeSelection, type Reply, sourceFields, validDetails, validKey, validSelection } from 'src/scripts/draft';

type Api = ReturnType<typeof createApi>;
type Row = { id: string; scriptDraft: string | null; scriptRevision: string | null };
const fields = [VARIABLE.field.scriptDraft, VARIABLE.field.scriptRevision];
export const permitted = (viewer: ViewerAccess) => fields.every((field) =>
  viewer.canReadField(VARIABLE.object, field) && viewer.canUpdateField(VARIABLE.object, field));

export const readDrafts = async (api: Api) => {
  const rows = await api.readAll<Row>('variables', 'id scriptDraft scriptRevision', '{ scriptRevision: { is: NOT_NULL } }');
  return rows.flatMap((row): Draft[] => {
    if (!row.scriptDraft) return [];
    try {
      const draft: Draft = JSON.parse(row.scriptDraft);
      if (!validKey(draft.key) || draft.variableId !== row.id || uid('script.source.' + draft.key) !== row.id
        || draft.revision !== row.scriptRevision || !validate(draft.revision) || !validSelection(draft.selected)
        || !Array.isArray(draft.conflicts) || !Array.isArray(draft.history) || !draft.fields) return [];
      return [draft];
    } catch {
      return [];
    }
  });
};

export const approvedScripts = async (api: Api, viewer: ViewerAccess) => {
  if (!permitted(viewer)) return [];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  return (await readDrafts(api)).flatMap(({ approved, paused, variableId }) => {
    if (paused !== false || !approved || !validate(approved.versionId) || !Number.isFinite(Date.parse(approved.approvedAt)) || !validDetails(approved.fields)) return [];
    const { script, eligibility, guardrails, startsOn, endsOn } = approved.fields;
    return startsOn <= today && today <= endsOn ? [{ variableId, versionId: approved.versionId, approvedAt: approved.approvedAt, startsOn, script, eligibility, guardrails }] : [];
  });
};

export const revise = (command: Exclude<Action, { action: 'list' }>, previous?: Draft): Draft | null => {
  if (!validKey(command.key) || (previous && previous.key !== command.key) || command.revision !== (previous?.revision ?? null)) return null;
  const revision = randomUUID();
  if (command.action === 'import') {
    if (!validSelection(command.selected)) return null;
    const selected = command.selected;
    const sourceRevision = uid(JSON.stringify([command.key, sourceFields.map((key) => selected[key])]));
    if (previous?.sourceRevision === sourceRevision) return previous;
    const sources = previous?.sources ?? [];
    return {
      study: previous?.study,
      sources: sources.some((row) => row.sourceRevision === sourceRevision) ? sources : [...sources, { sourceRevision, selected }],
      key: command.key, variableId: uid('script.source.' + command.key), selected, sourceRevision, revision,
      ...mergeSelection(selected, previous), history: previous?.history ?? [], approved: previous?.approved ?? null, paused: previous?.paused ?? false,
    };
  }
  if (!previous) return null;
  if (command.action === 'save' && validDetails(command.fields)) return { ...previous, fields: command.fields, revision, conflicts: [] };
  if (command.action === 'pause' && previous.approved) return { ...previous, paused: true, revision };
  if (command.action !== 'approve' || previous.conflicts.length || !validDetails(previous.fields)) return null;
  const { fields: details, selected, sourceRevision, approved } = previous;
  if (!previous.paused && approved?.sourceRevision === sourceRevision && JSON.stringify(approved.fields) === JSON.stringify(details)) return previous;
  return {
    ...previous, revision, paused: false,
    history: approved ? [...previous.history, approved] : previous.history,
    approved: { versionId: randomUUID(), approvedAt: new Date().toISOString(), fields: details, sourceRevision, selected },
  };
};

export const replaceDraft = async (api: Api, previous: Draft, next: Draft) => {
  const id = next.variableId;
  const value = { scriptDraft: JSON.stringify(next), scriptRevision: next.revision };
  const written = await api.updateByValueIds('Variable', 'Variables', [{ id, value }], (data) => data,
    'scriptRevision: { in: ' + JSON.stringify([previous.revision, next.revision]) + ' }');
  return written.includes(id);
};

const withoutStudy = ({ study: _study, ...draft }: Draft) => draft;

export const manageScripts = async (api: Api, viewer: ViewerAccess, command?: Action): Promise<Reply> => {
  if (!command || !permitted(viewer)) return { ok: false };
  const drafts = await readDrafts(api);
  if (command.action === 'list') return { ok: true, drafts: drafts.map(withoutStudy) };
  const previous = drafts.find((draft) => draft.key === command.key);
  const next = revise(command, previous);
  if (!next) return { ok: false };
  if (next === previous) return { ok: true, drafts: drafts.map(withoutStudy) };
  const id = next.variableId;
  if (previous) {
    if (!await replaceDraft(api, previous, next)) return { ok: false };
  } else {
    if (!viewer.canUpdateField(VARIABLE.object, VARIABLE.field.name)) return { ok: false };
    await api.createMany('Variable', 'Variables', [{ id, name: 'Call script ' + id.slice(0, 8), scriptDraft: JSON.stringify(next), scriptRevision: next.revision }]);
  }
  return { ok: true, drafts: [next, ...drafts.filter((draft) => draft.variableId !== id)].map(withoutStudy) };
};
