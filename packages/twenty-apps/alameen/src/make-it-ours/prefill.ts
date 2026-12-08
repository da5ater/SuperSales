import type { createApi } from 'src/jobs/api';

// Twenty's sample records, put in every workspace created through sign-up
// (workspace.service.ts prefillCreatedWorkspaceRecords). make-it-ours trashes them in this order, Opportunity's
// rows before the object is turned off. Each id is fixed in Twenty's source, under
// packages/twenty-server/src/engine/workspace-manager/standard-objects-prefill-data/utils/:
export const PREFILL = {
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

// Twenty's sample workflow "Create company when adding a new person" (prefill-workflows.util.ts:18-19). Not the
// hook's: workflow records follow the WORKFLOWS permission flag alone, which the app role does not hold, so
// alameen/dev/app.sh trashes it with a workspace API key (deleting a workflow deactivates its versions,
// workflow-delete-many.post-query.hook.ts, so its trigger stops). Twenty's dev seed writes this same id
// (dev-seeder-data.service.ts:329), so after a dev reset Apple's and YCombinator's copy goes to the trash too.
export const PREFILL_WORKFLOW = '887c6c06-fbc5-4b45-8d6b-f7b6b0f40b12';

export type PrefillPlural = keyof typeof PREFILL;
export type PrefillCandidate = { id: string; createdAt: string; createdBy: { source: string }; updatedBy: { source: string } };

// Twenty prefills the samples seconds before it installs the pre-installed apps. A sample older than this
// belongs to a workspace that existed before the app came, or is one a person restored from the trash
// (a restore keeps updatedBy SYSTEM): either way it stays. So although every hook run tries, samples only
// go in a workspace's first hour.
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

const capitalized = (plural: string) => plural[0].toUpperCase() + plural.slice(1);

// Soft-deletes Twenty's untouched samples (untouchedPrefill), so they sit in the trash; `dryRun` only counts
// them. Runs on every make-it-ours run, so a removal that failed is tried again on the next one. The
// delete repeats the untouched test, so a sample edited since the read is kept. A failure lands in the
// result per object and never fails the install: the samples are a nuisance, the app's install is not.
// alameen/dev/app.sh --check warns about samples still live, so a missed removal shows.
export const removePrefill = async (
  api: Pick<ReturnType<typeof createApi>, 'readAll' | 'gql'>,
  now: Date,
  dryRun = false,
): Promise<Partial<Record<PrefillPlural, number | string>>> => {
  const removed: Partial<Record<PrefillPlural, number | string>> = {};
  for (const plural of Object.keys(PREFILL) as PrefillPlural[]) {
    try {
      const found = await api.readAll<PrefillCandidate>(
        plural,
        'id createdAt createdBy { source } updatedBy { source }',
        `{ id: { in: ${JSON.stringify(PREFILL[plural])} } }`,
      );
      const ids = untouchedPrefill(plural, found, now);
      if (ids.length === 0) continue;
      if (dryRun) {
        removed[plural] = ids.length;
        continue;
      }
      const mutation = `delete${capitalized(plural)}`;
      const result = await api.gql<Record<string, { id: string }[]>>(
        `mutation($ids: [UUID!]!) { ${mutation}(filter: {
          id: { in: $ids }, createdBy: { source: { eq: SYSTEM } }, updatedBy: { source: { eq: SYSTEM } } }) { id } }`,
        { ids },
      );
      removed[plural] = result[mutation].length;
    } catch (error) {
      removed[plural] = `failed: ${(error as Error).message}`;
    }
  }
  return removed;
};
