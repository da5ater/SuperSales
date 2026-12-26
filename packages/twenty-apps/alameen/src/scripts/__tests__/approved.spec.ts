import { describe, expect, it, vi } from 'vitest';

import { type createApi } from 'src/jobs/api';
import { NO_ACCESS } from 'src/roles/viewer';
import { approvedScripts, manageScripts, revise } from 'src/scripts/approved';
import { type Draft, type Source } from 'src/scripts/draft';

const key = 'sample42';
const fields = {
  owner: 'Fiction', sourceChannel: 'Local', hypothesis: 'More replies', eligibility: 'Test buyers', guardrails: 'Manual only',
  startsOn: '2020-01-01', endsOn: '2099-01-01', check_after: '2099-02-01', script: 'Would a viewing help?', keep_rule: 'Ten replies', drop_rule: 'No replies',
};
const sparse = { type: 'script' };
const extended = {
  ...sparse, area: 'Calls', status: 'Draft', effort: 'Low', idea_from: '[[Example]]', tested_on: '2026-01-01', result: 'Unknown',
  keep_rule: 'Five replies', drop_rule: 'Two replies', check_after: '2099-01-01', evidence_channels: 'Voice', rules_status: 'Open',
};
const preview = (selected: Source, prior?: Draft) => revise({ action: 'import', key, selected, revision: prior?.revision ?? null }, prior)!;
const save = (draft: Draft, values = fields) => revise({ action: 'save', key, fields: values, revision: draft.revision }, draft)!;
const approve = (draft: Draft) => revise({ action: 'approve', key, revision: draft.revision }, draft)!;
const viewer = { ...NO_ACCESS, canReadField: () => true, canUpdateField: () => true };
const mockApi = (draft: Draft) => ({
  readAll: vi.fn(async () => [{ id: draft.variableId, scriptRevision: draft.revision, scriptDraft: JSON.stringify(draft) }]),
}) as unknown as ReturnType<typeof createApi>;

describe('private script approval', () => {
  it('keeps one identity and revision across repeated sparse previews and reordered fields', () => {
    const first = preview(sparse);
    expect(preview(sparse, first)).toBe(first);
    const next = preview(extended, first);
    expect(next.sources.map((row) => row.selected)).toEqual([sparse, extended]);
    expect(preview(sparse, next).sources).toEqual(next.sources);
    expect(next.variableId).toBe(first.variableId);
    expect(next.sourceRevision).not.toBe(first.sourceRevision);
    expect(preview(Object.fromEntries(Object.entries(extended).reverse()), next)).toBe(next);
    expect(preview({ ...sparse, privateBody: 'not allowed' } as Source)).toBeNull();
    expect(preview({})).toBeNull();
    expect(preview({ type: '---\ntype: script\n---\n## Private' })).toBeNull();
  });

  it('preserves manual criteria and requires confirmation of conflicts before approval', () => {
    const first = save(preview(sparse));
    const next = preview(extended, first);
    expect(next.fields).toEqual(fields);
    expect(next.conflicts).toEqual(['keep_rule', 'drop_rule', 'check_after']);
    expect(approve(next)).toBeNull();
    expect(approve(save(next)).approved?.fields).toEqual(fields);
    expect(revise({ action: 'approve', key, revision: first.revision }, next)).toBeNull();
    expect(save(next, { ...fields, endsOn: '2027-02-29' })).toBeNull();
  });

  it('only suggests explicitly approved versions and never copies private fields into the suggestion', async () => {
    const first = save(preview(sparse));
    expect(await approvedScripts(mockApi(first), viewer)).toEqual([]);
    const live = approve(first);
    const edited = save(live, { ...fields, script: 'A second opening' });
    expect(await approvedScripts(mockApi(edited), viewer)).toEqual([{
      variableId: live.variableId, versionId: live.approved?.versionId, approvedAt: live.approved?.approvedAt, startsOn: fields.startsOn,
      script: fields.script, guardrails: fields.guardrails, eligibility: fields.eligibility,
    }]);
    const second = approve(edited);
    expect(second.approved?.versionId).not.toBe(live.approved?.versionId);
    expect(second.history).toEqual([live.approved]);
    const paused = revise({ action: 'pause', key, revision: second.revision }, second)!;
    expect(await approvedScripts(mockApi(paused), viewer)).toEqual([]);
    expect(paused.approved).toEqual(second.approved);
  });

  it('does not read private variables when a seat lacks field access', async () => {
    const api = mockApi(preview(sparse));
    expect(await approvedScripts(api, NO_ACCESS)).toEqual([]);
    expect(await manageScripts(api, { ...viewer, canReadField: () => false }, { action: 'list' })).toEqual({ ok: false });
    expect(api.readAll).not.toHaveBeenCalled();
  });
});
