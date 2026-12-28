import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'target-build-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    ...process.env,
    ALAMEEN_BUILD_FETCH: '0',
    ALAMEEN_BUILD_CACHE: join(cwd, '.cache'),
  };
  const run = (cmd, ...args) =>
    execFileSync(cmd, args, { cwd, env, encoding: 'utf8' }).trim();
  const git = (...args) => run('git', ...args);
  const bash = (cmd) =>
    run('bash', '-euc', '. alameen/dev/lib.sh; ensure_dirs; ' + cmd);
  function write(path, text) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
  write(
    'alameen/dev/build-outputs.mjs',
    `
    console.log('packages/' + process.argv[3] + (process.argv[3] === 'twenty-front' ? '/build' : '/dist'));
    console.log('packages/twenty-shared/dist');
  `,
  );
  for (const file of [
    'lib.sh',
    'build-cache.sh',
    'build-key.mjs',
    'build-proof.mjs',
    'build-plan.sh',
  ]) {
    copyFileSync(
      new URL(file, import.meta.url),
      join(cwd, 'alameen/dev', file),
    );
  }
  git('init', '-q');
  write('.gitignore', '.cache/\n.run/\nbuild/\ndist/\n.env*\n');
  write('yarn.lock', 'a');
  write('packages/twenty-front/src/source.ts', 'export const value = 1');
  write('packages/twenty-server/src/source.ts', 'export const value = 1');
  write('packages/twenty-shared/src/index.ts', 'export * from "./a";');
  const generator = 'packages/twenty-shared/scripts/generateBarrels.ts';
  write(
    generator,
    'const log = (e: Error) => out(e instanceof Error ? e.stack ?? e.message : String(e));',
  );
  git('add', '.');
  write('packages/twenty-server/dist/main.js', 'server');
  write('packages/twenty-front/build/index.html', 'front');
  write('packages/twenty-front/build/chunk.js', 'chunk');
  write('packages/twenty-shared/dist/util.js', 'shared');
  bash(
    'cache_store server twenty-server "$(src_stamp server)" "$SERVER_OUT"; ' +
      'cache_store front twenty-front "$(src_stamp front)" "$FRONT_OUT"',
  );
  const plan = () =>
    run('bash', 'alameen/dev/build-plan.sh')
      .split('\n')
      .map((line) => line.split(' ')[1]);
  return { write, plan, bash, git, env, generator };
}

test('formatting reuses both targets, changed code or generated output invalidates consumers', (t) => {
  const { write, plan, generator, git } = fixture(t);
  const formatted =
    'const log = (e: Error) => out(\n e instanceof Error ? (e.stack ?? e.message) : String(e),\n);';
  write(generator, formatted);
  assert.deepEqual(plan(), ['reuse', 'reuse']);
  git('add', generator);
  assert.deepEqual(plan(), ['reuse', 'reuse']);
  write(generator, formatted.replace('e.stack', 'e.name'));
  assert.deepEqual(plan(), ['fetch-or-build', 'fetch-or-build']);
  write(generator, formatted);
  write('packages/twenty-shared/src/index.ts', 'export * from "./b";');
  assert.deepEqual(plan(), ['fetch-or-build', 'fetch-or-build']);
});

test('target-specific inputs, shared dependencies and effective environment', (t) => {
  const { write, plan, env } = fixture(t);
  const original = env.IS_DEBUG_MODE;
  env.IS_DEBUG_MODE = 'different';
  assert.deepEqual(plan(), ['reuse', 'fetch-or-build']);
  if (original === undefined) delete env.IS_DEBUG_MODE;
  else env.IS_DEBUG_MODE = original;
  write('packages/twenty-front/src/source.ts', 'export const value = 2');
  assert.deepEqual(plan(), ['reuse', 'fetch-or-build']);
  write('packages/twenty-front/src/source.ts', 'export const value = 1');
  write('packages/twenty-server/src/new.ts', 'export const newValue = true');
  assert.deepEqual(plan(), ['fetch-or-build', 'reuse']);
  write('yarn.lock', 'new');
  assert.deepEqual(plan(), ['fetch-or-build', 'fetch-or-build']);
});

test('damaged local chunks restore, damaged cache or missing dependency never passes', (t) => {
  const { write, plan, bash } = fixture(t);
  write('packages/twenty-front/build/chunk.js', 'broken');
  assert.deepEqual(plan(), ['reuse', 'restore']);
  bash(
    'cache_restore front "$(src_stamp front)"; ! stale_build front "$FRONT_OUT"',
  );
  assert.deepEqual(plan(), ['reuse', 'reuse']);
  write('packages/twenty-shared/dist/util.js', 'broken');
  assert.deepEqual(plan(), ['restore', 'restore']);
  bash(
    'echo bad > "$BUILD_CACHE/front/$(src_stamp front)/files/packages/twenty-front/build/index.html"; ' +
      'if cache_restore front "$(src_stamp front)"; then exit 1; fi',
  );
  assert.deepEqual(plan(), ['restore', 'fetch-or-build']);
});

test('Nx dotenv files and generator dependencies use their actual consumers', (t) => {
  const { write, plan } = fixture(t);
  write('packages/twenty-emails/src/mail.ts', 'export const mail = true');
  assert.deepEqual(plan(), ['fetch-or-build', 'reuse']);
  write(
    'packages/twenty-front-component-renderer/src/view.ts',
    'export const view = true',
  );
  assert.deepEqual(plan(), ['fetch-or-build', 'fetch-or-build']);
});

test('a dev flag reaches the preview and workspace dotenv changes reach both targets', (t) => {
  const { write, plan } = fixture(t);
  write(
    'alameen/dev/.env',
    'COMPOSE_PROJECT_NAME=alameen-test\nAPP_SECRET=test\nIS_DEBUG_MODE=on\n',
  );
  assert.deepEqual(plan(), ['reuse', 'fetch-or-build']);
  write('.env', 'NODE_ENV=other');
  assert.deepEqual(plan(), ['fetch-or-build', 'fetch-or-build']);
});

test('a missing dependency cannot be sealed, and edits during a build reject publication', (t) => {
  const { bash } = fixture(t);
  bash(
    'mv packages/twenty-shared/dist moved; ' +
      'if printf "%s\\n" packages/twenty-server/dist packages/twenty-shared/dist | ' +
      'build_proof server save "$REPO_ROOT" test "$RUN_DIR/invalid" 2>/dev/null; then exit 1; fi',
  );
  assert.throws(() =>
    bash('cache_store server twenty-server stale "$SERVER_OUT" 2>/dev/null'),
  );
});
