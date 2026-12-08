import { definePostInstallLogicFunction, type InstallPayload } from 'twenty-sdk/define';

import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { applyWrite, readObjects } from 'src/make-it-ours/metadata';
import { planMetadata } from 'src/make-it-ours/plan';
import { FIELDS, OBJECTS } from 'src/make-it-ours/state';

export const MAKE_IT_OURS = uid('logicFunction.makeItOurs');

// After every install and upgrade: bring Twenty's own objects, fields and menu to the state in
// src/make-it-ours/state.ts. It reads first and writes only what differs, so a second run writes nothing
// and a run that crashed midway converges on the next one.
const handler = async (payload: InstallPayload) => {
  const started = Date.now();
  const api = createApi();

  const objects = await readObjects(api);
  const writes = planMetadata(objects, { objects: OBJECTS, fields: FIELDS });
  for (const write of writes) await applyWrite(api, write);

  const summary = {
    payload,
    read: { objects: objects.length, fields: objects.reduce((n, o) => n + o.fields.length, 0) },
    written: {
      objects: writes.filter((w) => w.kind === 'object').length,
      fields: writes.filter((w) => w.kind === 'field').length,
    },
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
