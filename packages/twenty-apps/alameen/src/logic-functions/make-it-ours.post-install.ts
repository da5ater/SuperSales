import { definePostInstallLogicFunction, type InstallPayload } from 'twenty-sdk/define';

import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { applyWrite, readSnapshot } from 'src/make-it-ours/metadata';
import { plan, type Write } from 'src/make-it-ours/plan';
import { PREFILL, type PrefillCandidate, type PrefillPlural, removesPrefill, untouchedPrefill } from 'src/make-it-ours/prefill';
import { FIELDS, MENU_REMOVED_OBJECTS, OBJECTS, RECORD_PAGE_CARDS } from 'src/make-it-ours/state';

export const MAKE_IT_OURS = uid('logicFunction.makeItOurs');

const capitalized = (plural: string) => plural[0].toUpperCase() + plural.slice(1);

// Soft-deletes Twenty's untouched sample records (src/make-it-ours/prefill.ts), so they sit in the trash.
// The delete repeats the untouched test, so a sample edited since the read is kept. A failure is reported
// in the summary and does not fail the install: the samples are a nuisance, the app's install is not.
const removePrefill = async (api: ReturnType<typeof createApi>, now: Date) => {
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

// After every install and upgrade: bring Twenty's own objects, fields, cards and menu to the state in
// src/make-it-ours/state.ts. It reads first and writes only what differs, so a second run writes nothing
// and a run that crashed midway converges on the next one. alameen/dev/app.sh also calls it: with
// `dryRun` to report drift (`planned`, nothing written), and without to fix it.
const handler = async (payload: InstallPayload & { dryRun?: boolean }) => {
  const started = Date.now();
  const api = createApi();
  const dryRun = payload.dryRun === true;

  // First, while Opportunity is still on: a new workspace's sample records go to the trash.
  const prefillRemoved = !dryRun && removesPrefill(payload) ? await removePrefill(api, new Date(started)) : 'not a first install';
  const snapshot = await readSnapshot(api);
  const writes = plan(snapshot, { objects: OBJECTS, fields: FIELDS, cards: RECORD_PAGE_CARDS, menuRemovedObjects: MENU_REMOVED_OBJECTS });
  if (!dryRun) for (const write of writes) await applyWrite(api, write);

  const counts: Partial<Record<Write['kind'], number>> = {};
  for (const { kind } of writes) counts[kind] = (counts[kind] ?? 0) + 1;
  const summary = {
    payload,
    read: { objects: snapshot.objects.length, widgets: snapshot.widgets.length, menuItems: snapshot.menu.length },
    [dryRun ? 'planned' : 'written']: counts,
    prefillRemoved,
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };
  console.log(JSON.stringify(summary));
  return summary;
};

export default definePostInstallLogicFunction({
  universalIdentifier: MAKE_IT_OURS,
  name: 'make-it-ours',
  description: 'After install and upgrade: Opportunity off, Company shown as Offices, Arabic labels, our menu',
  timeoutSeconds: 120,
  handler,
  shouldRunOnVersionUpgrade: true,
  // A failure fails the install and shows in app-install.log, instead of a half-applied workspace.
  shouldRunSynchronously: true,
});
