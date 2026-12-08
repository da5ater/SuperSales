// Twenty's sample records, put in every workspace created through sign-up
// (workspace.service.ts prefillCreatedWorkspaceRecords). Removed in this order (the workflow first, so its trigger is off
// before any person goes; Opportunity's rows before the object is turned off). Each id is fixed in Twenty's source, under
// packages/twenty-server/src/engine/workspace-manager/standard-objects-prefill-data/utils/:
export const PREFILL = {
  // prefill-workflows.util.ts:18-19 ("Create company when adding a new person"). Deleting a workflow
  // deactivates its versions (workflow-delete-many.post-query.hook.ts), so its trigger stops.
  workflows: ['887c6c06-fbc5-4b45-8d6b-f7b6b0f40b12'],
  // prefill-companies.util.ts:4-8 (Airbnb, Anthropic, Stripe, Figma, Notion)
  companies: [
    'c776ee49-f608-4a77-8cc8-6fe96ae1e43f',
    'f45ee421-8a3e-4aa5-a1cf-7207cc6754e1',
    '1f70157c-4ea5-4d81-bc49-e1401abfbb94',
    '9d5bcf43-7d38-4e88-82cb-d6d4ce638bf0',
    '06290608-8bf0-4806-99ae-a715a6a93fad',
  ],
  // prefill-people.util.ts:12-16
  people: [
    'a2e78a5e-338b-46df-8811-fa08c7d19d35',
    '93c72d2e-e65c-44c4-99ad-f87f50349dcf',
    'edf6d445-13a7-4373-9a47-8f89e8c0a877',
    'b1e26fa6-c757-4c88-abfa-4b11f5cf3acf',
    '7a93d1e5-3f74-4945-8a65-d7f996083f72',
  ],
  // prefill-opportunities.util.ts:18-29
  opportunities: [
    '822639e5-9bf7-40f1-8882-a11140362339',
    'fc747edc-cb00-4078-8d6b-1fab2611dae4',
    '75de302f-1044-4957-8da4-1f67ebefd52b',
    '2beb07b0-340c-41d7-be33-5aa91757f329',
    '9543adcf-ec03-44e2-9233-3c2d3ebae98a',
    '9457f8e9-16ae-43b9-92ee-cbd21f3dded5',
  ],
  // prefill-dashboards.util.ts:10 (My First Dashboard)
  dashboards: ['f31ecf3b-87d3-4e8a-a84b-b6f0f3f8c7e2'],
} as const;

export type PrefillPlural = keyof typeof PREFILL;
export type PrefillCandidate = { id: string; createdAt: string; createdBy: { source: string }; updatedBy: { source: string } };

// Twenty prefills the samples seconds before it installs the pre-installed apps. A sample older than this
// belongs to a workspace that existed before the app came, or is one a person restored from the trash
// (a restore keeps updatedBy SYSTEM): either way it stays, so the removal happens once, at creation.
export const PREFILL_MAX_AGE_MS = 60 * 60 * 1000;

// The records of one object that are still Twenty's fresh, untouched samples: a fixed prefill id, created
// and last updated by SYSTEM (the prefill writes both; a person editing it makes updatedBy theirs), made
// within PREFILL_MAX_AGE_MS. Anything else, a dev-seed record or a sample someone edited, is kept.
export const untouchedPrefill = (plural: PrefillPlural, found: readonly PrefillCandidate[], now: Date): string[] => {
  const ids = new Set<string>(PREFILL[plural]);
  return found
    .filter(
      (r) =>
        ids.has(r.id) &&
        r.createdBy.source === 'SYSTEM' &&
        r.updatedBy.source === 'SYSTEM' &&
        now.getTime() - new Date(r.createdAt).getTime() < PREFILL_MAX_AGE_MS,
    )
    .map((r) => r.id);
};

// Only on the app's first install in a workspace: an upgrade never removes anything, and a workspace
// that already had the app (Apple, YCombinator, the production one after its first day) keeps what it has.
export const removesPrefill = (payload: { previousVersion?: string }) => payload.previousVersion === undefined;
