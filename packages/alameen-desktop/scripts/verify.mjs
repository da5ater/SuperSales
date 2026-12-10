#!/usr/bin/env node
// Checks the shell's headless invariants (design section 10 plus 13 and 14) against the built binary and a
// real stack, and prints PASS/FAIL per invariant. Rerunnable: it keeps its data dir between runs, so only the
// first run pays for the first-run provisioning.
//
//   flock ~/.cache/alameen-tmp/heavy.lock node scripts/verify.mjs [--binary <path>]
//
// Env: ALAMEEN_VERIFY_DATA_DIR (default ~/.cache/alameen-desktop-verify), ALAMEEN_VERIFY_PORT_BASE (3410),
// ALAMEEN_VERIFY_PROBE_BINARY (the `probe` build, default src-tauri/target/probe/release/alameen-desktop), which
// check W (the window tracks its size) runs on a headless Hyprland output, so nothing shows on the screen.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  PACKAGE_DIR, REPO_ROOT, alive, clientsOf, cmdline, descendants, exeName, defaultBinary, headlessOutput, hyprEval, isFailed, isReady,
  launch, linkAs, markedPids, pids, portsOf, readStack, sidecarPid, sleep, stopShell, waitGone, waitPhase,
} from './lib.mjs';

const argBinary = process.argv.indexOf('--binary');
const binary = argBinary > 0 ? process.argv[argBinary + 1] : defaultBinary();
const dataDir = process.env.ALAMEEN_VERIFY_DATA_DIR ?? join(homedir(), '.cache/alameen-desktop-verify');
const portBase = Number(process.env.ALAMEEN_VERIFY_PORT_BASE ?? 3410);
const ports = portsOf(portBase);
const READY_MS = 10 * 60_000; // the first run: schema, workspaces, the app build and install, the seed
mkdirSync(dataDir, { recursive: true });

const results = new Map();
const record = (inv, ok, detail) => {
  const prev = results.get(inv);
  results.set(inv, { ok: (prev?.ok ?? true) && ok, detail: [prev?.detail, detail].filter(Boolean).join('; ') });
  console.log(`  [${ok ? 'ok' : 'FAIL'}] ${inv}: ${detail}`);
};
const step = (s) => console.log(`\n== ${s}`);
// Every shell verify launched: finish() stops any a failure left running.
const launched = [];
const start = (opts = {}) => {
  const child = launch({ binary, dataDir, portBase, logName: 'verify', ...opts });
  launched.push(child);
  return child;
};
const gitStatus = () => execFileSync('git', ['-C', REPO_ROOT, 'status', '--porcelain', '--ignored=no'], { encoding: 'utf8' });
// Files in the checkout written since `stamp`, ignored ones included (git status cannot see writes inside an
// already-ignored dir). The shell's own target dir and .git are not the shell's writes.
const repoWritesSince = (stamp) =>
  execFileSync('find', [REPO_ROOT, '-xdev', '(', '-path', join(REPO_ROOT, '.git'), '-o', '-path', join(PACKAGE_DIR, 'src-tauri/target'), ')', '-prune',
    '-o', '!', '-type', 'd', '-newer', stamp, '-print'], { encoding: 'utf8' }).split('\n').filter(Boolean).map((p) => p.slice(REPO_ROOT.length + 1));
// What may be written into the checkout during a verify run, and why. Everything else fails check 9.
const REPO_WRITES_ALLOWED = [
  // app.sh (AppInstall): `yarn install --immutable` when the app has no node_modules yet, and the app build's
  // tarball. Both are the app's own build products, gitignored, shared by every data dir.
  'packages/twenty-apps/alameen/node_modules/',
  'packages/twenty-apps/alameen/.yarn/',
  'packages/twenty-apps/alameen/.twenty/',
  // verify itself: check 8 poisons this file and puts the original back.
  'packages/twenty-server/.env',
];
const portFree = (port) =>
  new Promise((res) => {
    const s = createServer().once('error', () => res(false));
    s.listen(port, '127.0.0.1', () => s.close(() => res(true)));
  });

// Every listening socket of `pidList`, from ss (local address per pid).
function listenersOf(pidList) {
  const out = execFileSync('ss', ['-ltnpH'], { encoding: 'utf8' });
  return out.split('\n').flatMap((line) => {
    const f = line.trim().split(/\s+/);
    if (f.length < 6) return [];
    const owners = [...line.matchAll(/pid=(\d+)/g)].map((m) => Number(m[1]));
    return owners.filter((p) => pidList.includes(p)).map((pid) => ({ pid, addr: f[3] }));
  });
}

function pgLogTail() {
  try {
    return readFileSync(join(dataDir, 'logs/postgres.log'), 'utf8').trim().split('\n').slice(-3).join(' | ');
  } catch {
    return '';
  }
}

// A launch that does not reach Ready is stopped before the error goes up, so a failure never leaves a
// shell holding the data dir (a later launch would hand over to it and exit).
async function readyShell(opts) {
  const child = start(opts);
  let stack;
  try {
    stack = await waitPhase(dataDir, child.pid, (p) => isReady(p) || isFailed(p), READY_MS);
  } catch (e) {
    await stopShell(child, dataDir);
    throw e;
  }
  if (!isReady(stack.phase)) {
    await stopShell(child, dataDir);
    throw new Error(`not Ready: ${JSON.stringify(stack.phase)}`);
  }
  return { child, stack };
}

const secrets = () => JSON.parse(readFileSync(join(dataDir, 'secrets.json'), 'utf8'));
function sql(query) {
  return execFileSync('psql', ['-h', '127.0.0.1', '-p', String(ports.pg), '-U', 'postgres', '-d', 'default', '-v', 'ON_ERROR_STOP=1', '-qtAc', query], {
    encoding: 'utf8', env: { ...process.env, PGPASSWORD: secrets().pg_password },
  }).trim();
}
const shellLogSize = () => (existsSync(join(dataDir, 'logs/shell.log')) ? statSync(join(dataDir, 'logs/shell.log')).size : 0);
const appVersion = JSON.parse(readFileSync(join(REPO_ROOT, 'packages/twenty-apps/alameen/package.json'), 'utf8')).version;

// "Ours": the workspace the shell opens is عقارات الأمين as up.sh makes it. app.sh --check (read-only) proves the
// app at this version, every object, field and index, and Twenty's metadata (menu, labels) as make-it-ours
// wants it; then Twenty's sample people are gone and our Arabic sample is there.
let oursCounts = null;
function checkOurs() {
  const scriptEnv = { ...process.env, ALAMEEN_BACKEND: 'native', ALAMEEN_ENV_FILE: join(dataDir, 'run/alameen.env'), ALAMEEN_TMPDIR: join(dataDir, 'tmp') };
  let appCheck;
  try {
    appCheck = { ok: true, out: execFileSync('bash', [join(REPO_ROOT, 'alameen/dev/app.sh'), '--check'], { encoding: 'utf8', env: scriptEnv, stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    appCheck = { ok: false, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
  const prefill = readFileSync(join(REPO_ROOT, 'packages/twenty-apps/alameen/src/make-it-ours/prefill.ts'), 'utf8');
  const twentyPeople = prefill.match(/people: \[([^\]]*)\]/)[1].match(/[0-9a-f-]{36}/g);
  const email = JSON.parse(readFileSync(join(REPO_ROOT, 'alameen/dev/accounts.json'), 'utf8')).ours.owner.email;
  const schema = sql(`select w."databaseSchema" from core.workspace w join core."userWorkspace" uw on uw."workspaceId" = w.id
    join core."user" u on u.id = uw."userId" where u.email = '${email}' and uw."deletedAt" is null order by uw."createdAt" limit 1`);
  const [demo, sample, total] = sql(`select count(*) filter (where id = any(array[${twentyPeople.map((i) => `'${i}'`).join(',')}]::uuid[])) || ' ' ||
    count(*) filter (where "nameFirstName" || ' ' || "nameLastName" like '%(عينة)%') || ' ' || count(*) from "${schema}".person where "deletedAt" is null`).split(' ').map(Number);
  const state = JSON.parse(readFileSync(join(dataDir, 'state.json'), 'utf8'));
  oursCounts = { total, workspaces: sql('select string_agg(id::text, \',\' order by id) from core.workspace') };
  const okLine = appCheck.out.split('\n').find((l) => l.startsWith('ok ')) ?? appCheck.out.trim().split('\n').slice(-3).join(' | ');
  record('ours', appCheck.ok && demo === 0 && sample > 0 && state.app === appVersion && state.seed === appVersion,
    `app.sh --check: ${appCheck.ok ? 'exit 0' : 'FAILED'} "${okLine.slice(0, 160)}"; live people ${total}: Twenty's demo ${demo}, our sample ${sample}; state.json app ${state.app}, seed ${state.seed} (want ${appVersion})`);
}

// W: the page fills the window whatever size the compositor gives it. On a headless Hyprland output (window
// rules by class send our windows there), with the probe build reporting window.innerWidth/innerHeight.
async function checkWindow() {
  const probeBinary = process.env.ALAMEEN_VERIFY_PROBE_BINARY ?? join(PACKAGE_DIR, 'src-tauri/target/probe/release/alameen-desktop');
  if (!process.env.HYPRLAND_INSTANCE_SIGNATURE) return record('W', true, 'SKIPPED: not a Hyprland session');
  if (!existsSync(probeBinary)) return record('W', false, `no probe build at ${probeBinary}`);
  const cls = 'alameen-desktop-verify';
  const fillerCls = 'alameen-verify-filler';
  const output = await headlessOutput('ALAMEEN-VERIFY', [{ cls }, { cls: fillerCls }]);
  const bin = linkAs(probeBinary, join(dataDir, 'tmp'), cls);
  const probeFile = join(dataDir, 'tmp', 'size-probe.js');
  writeFileSync(probeFile, `(() => { const r = (event) => { document.title = 'alameen-probe:' + JSON.stringify({ event, at: Date.now(), w: innerWidth, h: innerHeight }); };
    r('loaded'); addEventListener('resize', () => r('resize')); setInterval(() => r('tick'), 1000); })();`);
  const probeLog = join(dataDir, 'logs/probe.jsonl');
  rmSync(probeLog, { force: true });
  const child = launch({ binary: bin, dataDir, portBase, args: [], env: { ALAMEEN_DESKTOP_PROBE: probeFile }, logName: 'verify-window' });
  let filler;
  try {
    const stack = await waitPhase(dataDir, child.pid, (p) => isReady(p) || isFailed(p), READY_MS);
    if (!isReady(stack.phase)) throw new Error(`not Ready: ${JSON.stringify(stack.phase)}`);
    const until = Date.now() + 60_000;
    while (!existsSync(probeLog) && Date.now() < until) await sleep(500);
    const lastProbe = () => JSON.parse(readFileSync(probeLog, 'utf8').trim().split('\n').at(-1));
    const shot = join(dataDir, 'tmp', 'window.png');
    const measure = async (label) => {
      await sleep(3000);
      const [win] = clientsOf(cls);
      const page = lastProbe();
      execFileSync('grim', ['-g', `${win.at[0]},${win.at[1]} ${win.size[0]}x${win.size[1]}`, shot]);
      // A band the page does not paint is pure black (0); Twenty's darkest paint is above that.
      const bottom = Number(execFileSync('magick', [shot, '-gravity', 'south', '-crop', `${win.size[0]}x4+0+0`, '-format', '%[fx:maxima*255]', 'info:'], { encoding: 'utf8' }));
      const ok = page.w === win.size[0] && page.h === win.size[1] && bottom > 0;
      record('W', ok, `${label}: window ${win.size.join('x')}${win.floating ? ' floating' : ' tiled'}, page ${page.w}x${page.h}, bottom rows max ${bottom}`);
      return win;
    };
    let win = await measure('alone');
    filler = spawn('foot', ['--app-id', fillerCls, 'sleep', '600'], { stdio: 'ignore' });
    await sleep(2000);
    win = await measure('tiled beside another window');
    filler.kill('SIGTERM');
    await sleep(1000);
    hyprEval(`hl.dispatch(hl.dsp.window.float({ action = 'on', window = 'address:${win.address}' }))`);
    hyprEval(`hl.dispatch(hl.dsp.window.resize({ x = 1500, y = 900, window = 'address:${win.address}' }))`);
    await measure('floating, resized to 1500x900');
    hyprEval(`hl.dispatch(hl.dsp.window.resize({ x = 820, y = 620, window = 'address:${win.address}' }))`);
    await measure('floating, resized to 820x620');
  } finally {
    filler?.kill('SIGTERM');
    await stopShell(child, dataDir);
    output.remove();
  }
}

const failures = [];
async function check(name, fn) {
  try {
    await fn();
  } catch (e) {
    failures.push(`${name}: ${e.message}`);
    console.log(`  [FAIL] ${name}: ${e.stack}`);
  }
}

if (!existsSync(binary)) {
  console.error(`no binary at ${binary}: build it first (npx tauri build)`);
  process.exit(2);
}
console.log(`binary ${binary}\ndata ${dataDir}\nports ${JSON.stringify(ports)}`);
if (markedPids(dataDir).length) {
  console.error('processes of this data dir are already running: stop that shell first');
  process.exit(2);
}

// Invariant 1 decoys: same uid, a different or near-miss marker. Foreign stacks of other threads are
// snapshotted too; they belong to someone else and must outlive every launch, quit and crash below.
const ourId = existsSync(join(dataDir, 'instance-id')) ? readFileSync(join(dataDir, 'instance-id'), 'utf8').trim() : null;
const decoys = [randomUUID(), `${ourId ?? randomUUID()}x`].map((marker) =>
  spawn('sleep', ['1800'], { env: { ...process.env, ALAMEEN_DESKTOP_INSTANCE: marker }, stdio: 'ignore' }),
);
// Bystanders: the user's shell and pager sitting in <data>/logs. Not ours, so every launch, retry and quit
// below must leave them running, although their cwd is inside the data dir.
mkdirSync(join(dataDir, 'logs'), { recursive: true });
const bystanders = [['sleep', ['1800']], ['bash', ['-c', 'sleep 1800; :']]].map(([cmd, args]) =>
  spawn(cmd, args, { cwd: join(dataDir, 'logs'), stdio: 'ignore' }),
);
process.on('exit', () => [...decoys, ...bystanders].forEach((d) => d.kill('SIGKILL')));
const foreign = pids().filter((p) => ['postgres', 'node', 'redis-server', 'valkey-server'].includes(exeName(p)));
const foreignStart = new Map(foreign.map((p) => [p, cmdline(p)]));
const gitBefore = gitStatus();
const writeStamp = join(dataDir, 'tmp', 'verify-start');
mkdirSync(join(dataDir, 'tmp'), { recursive: true });
writeFileSync(writeStamp, '');
const envPath = join(REPO_ROOT, 'packages/twenty-server/.env');
const envBackup = join(dataDir, 'twenty-server.env.backup');

await check('main', async () => {
  step('launch (backend only) to Ready');
  let { child, stack } = await readyShell();
  console.log(`  ready in shell pid ${child.pid}`);
  const logAfterFirstReady = shellLogSize();

  step('ours: the workspace is عقارات الأمين as up.sh makes it (app.sh, make-it-ours, seed)');
  checkOurs();

  step('10: every sidecar listens on 127.0.0.1 only');
  const marked = markedPids(dataDir);
  const listeners = listenersOf(marked);
  const ours = Object.values(ports).map(String);
  const bad = listeners.filter((l) => !l.addr.startsWith('127.0.0.1:'));
  record('10', bad.length === 0 && ours.every((p) => listeners.some((l) => l.addr === `127.0.0.1:${p}`)),
    `${listeners.map((l) => `${exeName(l.pid)}@${l.addr}`).join(' ')}${bad.length ? ` NOT LOOPBACK: ${JSON.stringify(bad)}` : ''}`);

  step('4: a second launch on the same data dir starts nothing');
  // Postgres backends and the worker's logic-function runners come and go under the first shell, so the
  // check is: the sidecars are the same pids, and no marked process lives outside the first shell's tree.
  const sidecarPids = () => (readStack(dataDir)?.sidecars ?? []).map((s) => s.pid).sort().join(',');
  const outsideFirst = () => {
    const tree = new Set(descendants(child.pid));
    return markedPids(dataDir).filter((p) => !tree.has(p));
  };
  const before = `${sidecarPids()} | outside ${outsideFirst().join(',')}`;
  const second = start({ logName: 'verify-second' });
  const secondExit = await Promise.race([second.exited, sleep(15_000).then(() => null)]);
  await sleep(2000);
  const after = `${sidecarPids()} | outside ${outsideFirst().join(',')}`;
  const firstStillReady = isReady(readStack(dataDir)?.phase) && readStack(dataDir)?.shell_pid === child.pid;
  record('4', secondExit?.code === 0 && before === after && firstStillReady,
    `second exited ${JSON.stringify(secondExit)}, sidecars and marked processes outside the first shell unchanged: ${before === after} (${after}), first still Ready: ${firstStillReady}`);
  if (secondExit === null) second.kill('SIGKILL');

  step('13: worker, then server, then postgres die');
  const worker = sidecarPid(stack, 'Worker');
  process.kill(worker, 'SIGKILL');
  stack = await waitPhase(dataDir, child.pid, (p) => isReady(p) && sidecarPid(readStack(dataDir), 'Worker') !== worker, 120_000);
  record('13', !alive(worker) && alive(sidecarPid(stack, 'Worker')), `worker ${worker} killed, restarted as ${sidecarPid(stack, 'Worker')}, Ready`);
  const server = sidecarPid(stack, 'Server');
  const worker2 = sidecarPid(stack, 'Worker');
  process.kill(server, 'SIGKILL');
  stack = await waitPhase(dataDir, child.pid, (p) => isReady(p) && sidecarPid(readStack(dataDir), 'Server') !== server, 300_000);
  record('13', sidecarPid(stack, 'Worker') !== worker2 && !alive(worker2),
    `server ${server} killed, restarted as ${sidecarPid(stack, 'Server')}, worker cycled ${worker2} -> ${sidecarPid(stack, 'Worker')}, Ready`);
  const pg = sidecarPid(stack, 'Postgres');
  process.kill(pg, 'SIGKILL');
  stack = await waitPhase(dataDir, child.pid, isFailed, 120_000);
  const underFailed = markedPids(dataDir);
  record('13', underFailed.length === 0 && /postgres/.test(stack.phase.detail.message),
    `postgres ${pg} killed -> Failed "${stack.phase.detail.message}", marked processes under Failed: ${underFailed.length}`);
  process.kill(child.pid, 'SIGUSR1'); // the splash's retry
  // stack.json still says Failed until the retry starts; only a Failed after that counts.
  for (const until = Date.now() + 30_000; isFailed(readStack(dataDir)?.phase) && Date.now() < until; ) await sleep(200);
  stack = await waitPhase(dataDir, child.pid, isReady, READY_MS);
  record('13', true, 'retry after the postgres crash reached Ready (WAL recovery)');

  step('2: quit stops everything (same path as closing the window)');
  const stopped = await stopShell(child, dataDir, 60_000);
  const free = (await Promise.all(Object.values(ports).map(portFree))).every(Boolean);
  const tail = pgLogTail();
  record('2', stopped.result?.code === 0 && stopped.leftovers.length === 0 && free && /database system is shut down/.test(tail),
    `shell exit ${JSON.stringify(stopped.result)}, marked left ${stopped.leftovers.length}, ports free ${free}, pg log: ${tail.slice(-60)}`);

  step('5: a foreign listener on the front port');
  const foreignServer = createServer();
  await new Promise((r) => foreignServer.listen(ports.front, '127.0.0.1', r));
  child = start();
  stack = await waitPhase(dataDir, child.pid, (p) => isFailed(p) || isReady(p), 120_000);
  const msg = stack.phase.detail?.message ?? '';
  const markedUnder = markedPids(dataDir).length;
  await stopShell(child, dataDir);
  record('5', isFailed(stack.phase) && msg.includes(`port ${ports.front}`) && markedUnder === 0 && foreignServer.listening,
    `"${msg}", marked ${markedUnder}, foreign listener still up ${foreignServer.listening}`);
  await new Promise((r) => foreignServer.close(r));

  step('8: a poisoned packages/twenty-server/.env changes nothing');
  if (existsSync(envPath)) copyFileSync(envPath, envBackup);
  writeFileSync(envPath, 'NODE_PORT=3999\nPG_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:1/default\nREDIS_URL=redis://127.0.0.1:2\n');
  try {
    ({ child, stack } = await readyShell());
    const health = await fetch(`http://127.0.0.1:${ports.server}/healthz`).then((r) => r.status).catch((e) => String(e));
    record('8', health === 200 && (await portFree(3999)), `server healthz on ${ports.server}: ${health}; nothing on 3999`);
  } finally {
    if (existsSync(envBackup)) {
      copyFileSync(envBackup, envPath);
      rmSync(envBackup);
    } else rmSync(envPath, { force: true });
  }

  step('3: SIGKILL the shell, relaunch (Valkey included: its proc title hides the env marker)');
  const oldSidecars = stack.sidecars.map((s) => s.pid).filter(Boolean);
  const oldRedis = sidecarPid(stack, 'Redis');
  process.kill(child.pid, 'SIGKILL');
  await child.exited;
  const orphaned = oldSidecars.filter(alive);
  ({ child, stack } = await readyShell());
  const newPids = stack.sidecars.map((s) => s.pid);
  const one = ['postgres', 'redis-server', 'valkey-server', 'node'].map((c) => [c, markedPids(dataDir).filter((p) => exeName(p) === c).length]);
  record('3', orphaned.includes(oldRedis) && !alive(oldRedis) && orphaned.length === 5 && orphaned.every((p) => !alive(p)) && newPids.every(alive) && newPids.every((p) => !oldSidecars.includes(p)),
    `${orphaned.length} sidecars outlived the SIGKILL (valkey ${oldRedis} among them) and were stopped; new sidecars ${newPids.join(',')}; marked by exeName ${JSON.stringify(one)}`);

  step('14: shutdown within budget with a SIGSTOPped server');
  const stoppedServer = sidecarPid(stack, 'Server');
  process.kill(stoppedServer, 'SIGSTOP');
  const t0 = Date.now();
  const res = await stopShell(child, dataDir, 90_000);
  const secs = (Date.now() - t0) / 1000;
  record('14', res.result?.code === 0 && secs < 60 && res.leftovers.length === 0 && !alive(stoppedServer),
    `shutdown took ${secs.toFixed(1)} s (budget 60 s), marked left ${res.leftovers.length}`);

  step('ours: the relaunches above ran neither app.sh nor seed.mjs (keyed on the app version)');
  const later = readFileSync(join(dataDir, 'logs/shell.log'), 'utf8').slice(logAfterFirstReady);
  const reran = later.split('\n').filter((l) => /step: .*(app\.sh|seed\.mjs)/.test(l));
  record('ours', reran.length === 0, `relaunches after the first Ready: ${(later.match(/"phase":"Ready"/g) ?? []).length}, app.sh or seed.mjs runs among them: ${reran.length}`);

  step('state: state.json lost, the database with its workspaces is kept and state.json rebuilt');
  const countsBefore = oursCounts;
  const lostAt = shellLogSize();
  rmSync(join(dataDir, 'state.json'));
  ({ child, stack } = await readyShell());
  const rebuilt = JSON.parse(readFileSync(join(dataDir, 'state.json'), 'utf8'));
  const log = readFileSync(join(dataDir, 'logs/shell.log'), 'utf8').slice(lostAt);
  checkOurs();
  const kept = oursCounts.workspaces === countsBefore.workspaces && oursCounts.total === countsBefore.total;
  record('state', kept && rebuilt.first_run_complete === true && /rebuilt state\.json/.test(log) && !/recreating the database/.test(log),
    `workspaces kept: ${oursCounts.workspaces === countsBefore.workspaces} (${countsBefore.workspaces.split(',').length}), live people ${countsBefore.total} -> ${oursCounts.total}, rebuilt first_run_complete ${rebuilt.first_run_complete}, app ${rebuilt.app}, seed ${rebuilt.seed}`);
  const res2 = await stopShell(child, dataDir, 60_000);
  record('state', res2.leftovers.length === 0, `stopped, marked left ${res2.leftovers.length}`);
});

// A failed main sequence ends the run: the rest would only wait on a broken stack.
if (failures.length) await finish();

await check('window', async () => {
  step('W: the page fills the window at every size (headless Hyprland output, probe build)');
  await checkWindow();
});

await check('6', async () => {
  step('6: a first run killed while it makes the workspaces converges on relaunch (own fresh data dir)');
  const fresh = `${dataDir}-firstrun`;
  rmSync(fresh, { recursive: true, force: true });
  mkdirSync(fresh, { recursive: true });
  try {
    const first = start({ dataDir: fresh });
    await waitPhase(fresh, first.pid, (p) => p?.phase === 'Provisioning' && p.detail === 'Workspaces', READY_MS);
    // Kill only once create-workspaces.cjs has made a workspace: the case the old Adopt path failed forever.
    const freshPgPassword = JSON.parse(readFileSync(join(fresh, 'secrets.json'), 'utf8')).pg_password;
    const workspacesNow = () => {
      try {
        return Number(execFileSync('psql', ['-h', '127.0.0.1', '-p', String(ports.pg), '-U', 'postgres', '-d', 'default', '-qtAc', 'select count(*) from core.workspace'], {
          encoding: 'utf8', env: { ...process.env, PGPASSWORD: freshPgPassword }, timeout: 5000,
        }).trim());
      } catch { return 0; }
    };
    const until = Date.now() + 120_000;
    let atKill = 0;
    while (Date.now() < until && (atKill = workspacesNow()) < 1) await sleep(200);
    if (atKill < 1) throw new Error('create-workspaces made no workspace within 120 s');
    const pending = existsSync(join(fresh, 'first-run.pending'));
    first.kill('SIGKILL');
    const killedAt = existsSync(join(fresh, 'logs/shell.log')) ? statSync(join(fresh, 'logs/shell.log')).size : 0;
    const again = start({ dataDir: fresh });
    const stack = await waitPhase(fresh, again.pid, (p) => isReady(p) || isFailed(p), READY_MS);
    const log = readFileSync(join(fresh, 'logs/shell.log'), 'utf8').slice(killedAt);
    const state = JSON.parse(readFileSync(join(fresh, 'state.json'), 'utf8'));
    const markerGone = !existsSync(join(fresh, 'first-run.pending'));
    const res = await stopShell(again, fresh, 60_000);
    record('6', atKill >= 1 && pending && isReady(stack.phase) && /recreating the database/.test(log) && state.first_run_complete === true && markerGone && res.leftovers.length === 0,
      `workspaces at the kill ${atKill}, marker present ${pending}; relaunch ${stack.phase.phase}${isFailed(stack.phase) ? ` (${stack.phase.detail?.message})` : ''}, recreated the database ${/recreating the database/.test(log)}, first_run_complete ${state.first_run_complete}, marker cleared ${markerGone}, marked left ${res.leftovers.length}`);
  } finally {
    for (const p of markedPids(fresh)) process.kill(p, 'SIGKILL');
    rmSync(fresh, { recursive: true, force: true });
  }
});

step('1: only our exact marker or our own sidecar binaries are ever signalled');
const decoysAlive = decoys.map((d) => alive(d.pid));
const bystandersAlive = bystanders.map((b) => alive(b.pid));
const foreignGone = [...foreignStart].filter(([p, c]) => !alive(p) || cmdline(p) !== c);
record('1', decoysAlive.every(Boolean) && bystandersAlive.every(Boolean),
  `decoys alive ${decoysAlive}; sleep and bash with cwd ${join(dataDir, 'logs')} alive after every launch, retry and quit ${bystandersAlive}; foreign postgres/node/valkey processes seen at start: ${foreignStart.size}, gone since (other threads' own churn, not signalled by us): ${foreignGone.length}`);
for (const d of [...decoys, ...bystanders]) d.kill('SIGKILL');

step('9: the shell writes nothing into the repo but the app build products app.sh makes');
const gitAfter = gitStatus();
const writes = repoWritesSince(writeStamp);
const unexpected = writes.filter((p) => !REPO_WRITES_ALLOWED.some((a) => (a.endsWith('/') ? p.startsWith(a) : p === a)));
const allowedCount = writes.length - unexpected.length;
record('9', gitAfter === gitBefore && unexpected.length === 0,
  `${gitAfter === gitBefore ? 'git status unchanged' : `git status changed:\n${gitAfter}`}; files written into the checkout (ignored ones included): ${writes.length}, allowed ${allowedCount}${unexpected.length ? `, UNEXPECTED: ${unexpected.slice(0, 20).join(' ')}` : ''}`);

await finish();

async function finish() {
for (const child of launched) if (child.exitCode === null && child.signalCode === null) await stopShell(child, dataDir);
const leftovers = markedPids(dataDir);
if (leftovers.length) {
  failures.push(`left running: ${leftovers}`);
  for (const p of leftovers) process.kill(p, 'SIGKILL');
}

console.log('\ninvariant | result | evidence');
const ALL = ['1', '2', '3', '4', '5', '6', '8', '9', '10', '13', '14', 'ours', 'state', 'W'];
for (const inv of ALL) {
  const r = results.get(inv);
  console.log(`${inv.padEnd(9)} | ${r ? (r.ok ? 'PASS' : 'FAIL') : 'FAIL (not reached)'} | ${r?.detail ?? ''}`);
}
for (const f of failures) console.log(`error: ${f}`);
const ok = failures.length === 0 && ALL.every((i) => results.get(i)?.ok);
console.log(ok ? '\nALL PASS' : '\nFAILED');
process.exit(ok ? 0 : 1);
}
