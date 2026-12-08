import { definePostInstallLogicFunction, type InstallPayload } from 'twenty-sdk/define';

import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { applyWrite, readSnapshot } from 'src/make-it-ours/metadata';
import { plan, type Write } from 'src/make-it-ours/plan';
import { FIELDS, MENU_REMOVED_OBJECTS, OBJECTS, RECORD_PAGE_CARDS } from 'src/make-it-ours/state';

export const MAKE_IT_OURS = uid('logicFunction.makeItOurs');

// After every install and upgrade: bring Twenty's own objects, fields, cards and menu to the state in
// src/make-it-ours/state.ts. It reads first and writes only what differs, so a second run writes nothing
// and a run that crashed midway converges on the next one.
const handler = async (payload: InstallPayload) => {
  const started = Date.now();
  const api = createApi();

  const snapshot = await readSnapshot(api);
  const writes = plan(snapshot, { objects: OBJECTS, fields: FIELDS, cards: RECORD_PAGE_CARDS, menuRemovedObjects: MENU_REMOVED_OBJECTS });
  for (const write of writes) await applyWrite(api, write);

  const written: Partial<Record<Write['kind'], number>> = {};
  for (const { kind } of writes) written[kind] = (written[kind] ?? 0) + 1;
  const summary = {
    payload,
    read: { objects: snapshot.objects.length, widgets: snapshot.widgets.length, menuItems: snapshot.menu.length },
    written,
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
