// Use the same source list locally and in the existing CI job. Vitest follows transitive imports.
// The SDK manifest and filesystem assertions discover files outside that graph.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = 'packages/twenty-apps/alameen/';
const root = fileURLToPath(new URL('../../', import.meta.url));
const directory = resolve(root, app);
const invariants = [
  'src/__tests__/manifest.spec.ts',
  'src/__tests__/runtime-imports.spec.ts',
];

// File readers and nonliteral imports have no edge in Vitest's module graph.
const prefill = 'packages/twenty-server/src/engine/workspace-manager/standard-objects-prefill-data/utils/';
const contracts = new Map([
  ...['people', 'companies', 'opportunities', 'dashboards', 'workflows']
    .map((key) => [prefill + 'prefill-' + key + '.util.ts', 'src/make-it-ours/__tests__/prefill.spec.ts']),
  ...['connections', 'today', 'trial-provider', 'facebook-provider', 'api']
    .map((key) => ['.claude/skills/verify/' + key + '.mjs', 'src/connections/__tests__/trial.spec.ts']),
  ['packages/twenty-server/src/engine/core-modules/i18n/alameen.json', 'src/__tests__/manifest.spec.ts'],
  ['packages/twenty-shared/src/metadata/constants/reserved-metadata-name-keywords.constant.ts', 'src/__tests__/manifest.spec.ts'],
]);

// Keep these globs in step with discoverProcesses in the command center.
const processInputs = [
  'alameen/server/*.sh',
  'packages/alameen-desktop/sidecar/*',
  'packages/alameen-desktop/src-tauri/src/sidecar.rs',
  ...['mjs', 'cjs', 'js'].map((ext) => 'packages/alameen-desktop/jobs/*.' + ext),
];
const isProcessInput = (file) => processInputs.some((glob) => {
  const [prefix, suffix] = glob.split('*');
  if (suffix === undefined) return file === prefix;
  return file.startsWith(prefix) && file.endsWith(suffix) && !file.slice(prefix.length).includes('/');
});

export function appPlan(paths, present = existsSync) {
  if (!Array.isArray(paths)) throw new Error('Expected a changed-file list');
  const full = (reason) => ({ reason, args: ['run'] });
  if (!paths.length) return full('manual run or no usable diff');
  const files = new Set();
  for (const path of paths) {
    if (typeof path !== 'string') throw new Error('Expected a file path');
    if (contracts.has(path) || isProcessInput(path)) {
      const test = contracts.get(path) ?? 'src/__tests__/manifest.spec.ts';
      if (!present(resolve(directory, test))) throw new Error('Missing contract check ' + test);
      files.add(test);
      continue;
    }
    if (!path.startsWith(app)) return full('shared contract changed');
    const input = path.slice(app.length);
    const file = input.replace(/\/__snapshots__\/([\w.-]+\.spec\.ts)\.snap$/, '/$1');
    if (!/^src\/[\w./-]+\.tsx?$/.test(file) || file.split('/').includes('..') ||
        !present(resolve(directory, file))) return full('configuration, removal or unknown input');
    if (/^src\/realtor-line\/[^/]+\.ts$/.test(file)) files.add('src/realtor-line/__tests__/line.spec.ts');
    files.add(file);
  }
  if (![...files].every((file) => file.endsWith('.spec.ts'))) {
    for (const file of invariants) {
      if (!present(resolve(directory, file))) throw new Error('Missing contract check ' + file);
      files.add(file);
    }
  }
  return { reason: 'changed specs, importing tests and applicable contract checks', args: ['related', '--run', ...files] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , base, option] = process.argv;
  if (!base || base.startsWith('-') || (option && !['--plan', '--ci-scope'].includes(option))) {
    throw new Error('Use app-tests.mjs <base or CI> [--plan]');
  }
  const pathsOf = (args) =>
    execFileSync('git', [...args, '--', app, ...contracts.keys(), ...processInputs.map((glob) => ':(glob)' + glob), '.github/', 'alameen/dev/app-tests*.mjs'],
      { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  if (option === '--ci-scope') {
    const paths = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' ? ['.github/'] :
      pathsOf(['diff', '--name-only', '--no-renames', '-z', base, 'HEAD']);
    const json = JSON.stringify(paths);
    console.log('app=' + Boolean(paths.length));
    console.log('app_changes=' + (Buffer.byteLength(json) <= 48000 ? json : '[]'));
    process.exit(0);
  }
  const paths = base === 'CI' ? JSON.parse(process.env.APP_CHANGES) : [
    ...pathsOf(['diff', '--name-only', '--no-renames', '-z', base]),
    ...pathsOf(['ls-files', '--others', '--exclude-standard', '-z']),
  ];
  const { reason, args } = appPlan(paths);
  console.log(reason, JSON.stringify(args));
  if (option !== '--plan' && args[0] === 'run' && base !== 'CI') {
    throw new Error('Review the uncertain scope and select explicit app tests before setup');
  }
  if (option !== '--plan') {
    const result = spawnSync(resolve(directory, 'node_modules/.bin/vitest'), args, {
      cwd: directory, stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=4096' },
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
}
