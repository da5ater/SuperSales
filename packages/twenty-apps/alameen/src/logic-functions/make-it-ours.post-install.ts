import { definePostInstallLogicFunction, type InstallPayload } from 'twenty-sdk/define';

import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { applyWrite, readSnapshot } from 'src/make-it-ours/metadata';
import { plan, type Write } from 'src/make-it-ours/plan';
import { removePrefill } from 'src/make-it-ours/prefill';
import { FIELDS, MENU_REMOVED_OBJECTS, OBJECTS, RECORD_PAGE_CARDS } from 'src/make-it-ours/state';

export const MAKE_IT_OURS = uid('logicFunction.makeItOurs');

// After every install and upgrade: bring Twenty's own objects, fields, cards and menu to the state in
// src/make-it-ours/state.ts, and trash Twenty's fresh sample records (src/make-it-ours/prefill.ts). It reads
// first and writes only what differs, so a second run writes nothing and a run that crashed midway
// converges on the next one. alameen/dev/app.sh also calls it: with `dryRun` to report drift (`planned`,
// nothing written), and without to fix it.
const handler = async (payload: InstallPayload & { dryRun?: boolean }) => {
  const started = Date.now();
  const api = createApi();
  const dryRun = payload.dryRun === true;

  // First, while Opportunity is still on: a new workspace's sample records go to the trash. Every run, not
  // only the first install, so a removal that failed is retried; the guards in prefill.ts keep it to samples.
  const prefill = await removePrefill(api, new Date(started), dryRun);
  const snapshot = await readSnapshot(api);
  const writes = plan(snapshot, { objects: OBJECTS, fields: FIELDS, cards: RECORD_PAGE_CARDS, menuRemovedObjects: MENU_REMOVED_OBJECTS });
  if (!dryRun) for (const write of writes) await applyWrite(api, write);

  const counts: Partial<Record<Write['kind'], number>> = {};
  for (const { kind } of writes) counts[kind] = (counts[kind] ?? 0) + 1;
  const summary = {
    payload,
    read: { objects: snapshot.objects.length, widgets: snapshot.widgets.length, menuItems: snapshot.menu.length },
    [dryRun ? 'planned' : 'written']: counts,
    [dryRun ? 'prefillPlanned' : 'prefillRemoved']: prefill,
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
  // A metadata read or write that fails fails the install and shows in app-install.log, instead of a
  // half-applied workspace. The sample removal never does: its failures are caught into the summary.
  shouldRunSynchronously: true,
});
