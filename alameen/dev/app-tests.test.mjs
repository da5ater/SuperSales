import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appPlan } from './app-tests.mjs';

const app = 'packages/twenty-apps/alameen/';
const job = app + 'src/jobs/commission.ts';
const spec = app + 'src/logic-functions/__tests__/commission.spec.ts';

test('direct tests stay narrow, code includes file-based contracts once', () => {
  assert.deepEqual(appPlan([spec]).args, ['related', '--run', spec.slice(app.length)]);
  const snapshot = app + 'src/__tests__/__snapshots__/manifest.spec.ts.snap';
  assert.deepEqual(appPlan([snapshot]).args, ['related', '--run', 'src/__tests__/manifest.spec.ts']);
  const { args } = appPlan([job, spec, job, snapshot]);
  assert.equal(args.filter((file) => file === 'src/jobs/commission.ts').length, 1);
  assert.ok(args.includes('src/__tests__/manifest.spec.ts'));
  assert.ok(args.includes('src/__tests__/runtime-imports.spec.ts'));
  assert.ok(args.includes(spec.slice(app.length)));
});

test('a deletion, unknown file, manual run or shared input keeps mandatory app coverage', () => {
  for (const paths of [[], [job, app + 'yarn.lock'], [app + 'src/old.ts'], [job, '.github/workflows/ci.yaml'],
    [app + 'src/../escape.ts'], [app + 'src/a\nargument.ts']]) {
    assert.deepEqual(appPlan(paths).args, ['run']);
  }
  assert.throws(() => appPlan([job], (path) => !path.endsWith('manifest.spec.ts')), /Missing contract/);
});

test('server prefill and dynamic verifier imports keep their contract even beside a changed spec', () => {
  const external = 'packages/twenty-server/src/engine/workspace-manager/standard-objects-prefill-data/utils/prefill-people.util.ts';
  const helper = '.claude/skills/verify/facebook-provider.mjs';
  const { args } = appPlan([external, helper, spec]);
  assert.deepEqual(args, ['related', '--run', 'src/make-it-ours/__tests__/prefill.spec.ts',
    'src/connections/__tests__/trial.spec.ts', spec.slice(app.length)]);
});

test('registered server and desktop processes reach the manifest without dragging in unrelated jobs', () => {
  for (const path of ['alameen/server/install.sh', 'packages/alameen-desktop/sidecar/run',
    'packages/alameen-desktop/jobs/notify.cjs', 'packages/alameen-desktop/src-tauri/src/sidecar.rs']) {
    assert.deepEqual(appPlan([path, spec]).args.slice(2), ['src/__tests__/manifest.spec.ts', spec.slice(app.length)]);
  }
  assert.ok(appPlan([app + 'src/realtor-line/publish.ts']).args.includes('src/realtor-line/__tests__/line.spec.ts'));
  assert.ok(!appPlan([job]).args.includes('src/realtor-line/__tests__/line.spec.ts'));
});
