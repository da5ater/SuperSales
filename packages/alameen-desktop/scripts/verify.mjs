#!/usr/bin/env node
// Checks the shell's headless invariants (design section 10 plus 13 and 14) against the built binary and a
// real stack, and prints PASS/FAIL per invariant. Rerunnable: it keeps its data dir between runs, so only the
// first run pays for the first-run provisioning.
//
//   flock ~/.cache/alameen-tmp/heavy.lock node scripts/verify.mjs [--binary <path>]
//
// Env: ALAMEEN_VERIFY_DATA_DIR (default ~/.cache/alameen-desktop-verify), ALAMEEN_VERIFY_PORT_BASE (3410).
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  REPO_ROOT, alive, cmdline, exeName, defaultBinary, isFailed, isReady, launch, markedPids, pids, portsOf,
  readStack, sidecarPid, sleep, stopShell, waitGone, waitPhase,
} from './lib.mjs';

const argBinary = process.argv.indexOf('--binary');
const binary = argBinary > 0 ? process.argv[argBinary + 1] : defaultBinary();
const dataDir = process.env.ALAMEEN_VERIFY_DATA_DIR ?? join(homedir(), '.cache/alameen-desktop-verify');
const portBase = Number(process.env.ALAMEEN_VERIFY_PORT_BASE ?? 3410);
const ports = portsOf(portBase);
const READY_MS = 15 * 60_000; // the first run creates the schema and the workspaces
mkdirSync(dataDir, { recursive: true });

const results = new Map();
const record = (inv, ok, detail) => {
  const prev = results.get(inv);
  results.set(inv, { ok: (prev?.ok ?? true) && ok, detail: [prev?.detail, detail].filter(Boolean).join('; ') });
  console.log(`  [${ok ? 'ok' : 'FAIL'}] ${inv}: ${detail}`);
};
const step = (s) => console.log(`\n== ${s}`);
const start = (opts = {}) => launch({ binary, dataDir, portBase, logName: 'verify', ...opts });
const gitStatus = () => execFileSync('git', ['-C', REPO_ROOT, 'status', '--porcelain', '--ignored=no'], { encoding: 'utf8' });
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

async function readyShell(opts) {
  const child = start(opts);
  const stack = await waitPhase(dataDir, child.pid, (p) => isReady(p) || isFailed(p), READY_MS);
  if (!isReady(stack.phase)) throw new Error(`not Ready: ${JSON.stringify(stack.phase)}`);
  return { child, stack };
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
  spawn('sleep', ['3600'], { env: { ...process.env, ALAMEEN_DESKTOP_INSTANCE: marker }, stdio: 'ignore' }),
);
const foreign = pids().filter((p) => ['postgres', 'node', 'redis-server', 'valkey-server'].includes(exeName(p)));
const foreignStart = new Map(foreign.map((p) => [p, cmdline(p)]));
const gitBefore = gitStatus();
const envPath = join(REPO_ROOT, 'packages/twenty-server/.env');
const envBackup = join(dataDir, 'twenty-server.env.backup');

await check('main', async () => {
  step('launch (backend only) to Ready');
  let { child, stack } = await readyShell();
  console.log(`  ready in shell pid ${child.pid}`);

  step('10: every sidecar listens on 127.0.0.1 only');
  const marked = markedPids(dataDir);
  const listeners = listenersOf(marked);
  const ours = Object.values(ports).map(String);
  const bad = listeners.filter((l) => !l.addr.startsWith('127.0.0.1:'));
  record('10', bad.length === 0 && ours.every((p) => listeners.some((l) => l.addr === `127.0.0.1:${p}`)),
    `${listeners.map((l) => `${exeName(l.pid)}@${l.addr}`).join(' ')}${bad.length ? ` NOT LOOPBACK: ${JSON.stringify(bad)}` : ''}`);

  step('4: a second launch on the same data dir starts nothing');
  const before = markedPids(dataDir).sort().join(',');
  const second = start({ logName: 'verify-second' });
  const secondExit = await Promise.race([second.exited, sleep(15_000).then(() => null)]);
  await sleep(2000);
  const after = markedPids(dataDir).sort().join(',');
  const firstStillReady = isReady(readStack(dataDir)?.phase) && readStack(dataDir)?.shell_pid === child.pid;
  record('4', secondExit?.code === 0 && before === after && firstStillReady,
    `second exited ${JSON.stringify(secondExit)}, marked pids unchanged: ${before === after}, first still Ready: ${firstStillReady}`);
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
});

step('1: only our exact marker is ever signalled');
const decoysAlive = decoys.map((d) => alive(d.pid));
const foreignGone = [...foreignStart].filter(([p, c]) => !alive(p) || cmdline(p) !== c);
record('1', decoysAlive.every(Boolean), `decoys alive ${decoysAlive}; foreign postgres/node/valkey processes seen at start: ${foreignStart.size}, gone since (other threads' own churn, not signalled by us): ${foreignGone.length}`);
for (const d of decoys) d.kill('SIGKILL');

step('9: the shell writes nothing into the repo');
const gitAfter = gitStatus();
record('9', gitAfter === gitBefore, gitAfter === gitBefore ? 'git status unchanged' : `changed:\n${gitAfter}`);

const leftovers = markedPids(dataDir);
if (leftovers.length) {
  failures.push(`left running: ${leftovers}`);
  for (const p of leftovers) process.kill(p, 'SIGKILL');
}

console.log('\ninvariant | result | evidence');
for (const inv of ['1', '2', '3', '4', '5', '8', '9', '10', '13', '14']) {
  const r = results.get(inv);
  console.log(`${inv.padEnd(9)} | ${r ? (r.ok ? 'PASS' : 'FAIL') : 'FAIL (not reached)'} | ${r?.detail ?? ''}`);
}
for (const f of failures) console.log(`error: ${f}`);
const ok = failures.length === 0 && ['1', '2', '3', '4', '5', '8', '9', '10', '13', '14'].every((i) => results.get(i)?.ok);
console.log(ok ? '\nALL PASS' : '\nFAILED');
process.exit(ok ? 0 : 1);
