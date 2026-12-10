#!/usr/bin/env node
// RAM of the whole stack, shell vs browser (design section 8). Unit: PSS from /proc/<pid>/smaps_rollup,
// summed per process set; RSS beside it. Sets: stack = every process carrying the data dir's instance
// marker (postgres backends included); client = the shell and its descendants (WebKit web and network
// processes), or the browser's process tree.
//
// Each run starts a fresh stack on the same data dir and heaps, signs in through the real form (scenario.js),
// proves it, idles 60 s, samples 5 times 5 s apart (median = idle), browses People, Companies,
// Opportunities, Tasks and one person record, settles 30 s, samples again (browsing).
//
//   flock ~/.cache/alameen-tmp/heavy.lock node scripts/measure-ram.mjs [--runs 3] [--arms shell,chromium]
//
// The shell arm needs a binary built with `--features probe` (ALAMEEN_MEASURE_BINARY, default
// src-tauri/target/probe/release/alameen-desktop). Chromium is Playwright's, from PLAYWRIGHT_BROWSERS_PATH.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, freemem, totalmem } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import {
  PACKAGE_DIR, REPO_ROOT, cmdline, exeName, descendants, headlessOutput, isFailed, isReady, launch, linkAs, markedPids, pids,
  sleep, stopShell, waitPhase,
} from './lib.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const RUNS = Number(arg('runs', 3));
const ARMS = arg('arms', 'shell,chromium').split(',');
const IDLE_MS = Number(arg('idle-ms', 60_000));
const SAMPLES = 5;
const SAMPLE_GAP_MS = 5000;
const DWELL_MS = 10_000;
const SETTLE_MS = 30_000;
const binary = process.env.ALAMEEN_MEASURE_BINARY ?? join(PACKAGE_DIR, 'src-tauri/target/probe/release/alameen-desktop');
const dataDir = process.env.ALAMEEN_MEASURE_DATA_DIR ?? join(homedir(), '.cache/alameen-desktop-measure');
const portBase = Number(process.env.ALAMEEN_MEASURE_PORT_BASE ?? 3420);
const outDir = arg('out', join(homedir(), '.claude/orchestrate/alameen/handoffs/b4'));
const accounts = JSON.parse(readFileSync(join(REPO_ROOT, 'alameen/dev/accounts.json'), 'utf8'));
const owner = accounts.ours.owner;
mkdirSync(dataDir, { recursive: true });
mkdirSync(outDir, { recursive: true });

// Idle starts at sign-in; the scenario starts browsing after idle sampling is over.
const browseAfterMs = IDLE_MS + SAMPLES * SAMPLE_GAP_MS + 5000;
const scenario = readFileSync(join(PACKAGE_DIR, 'scripts/scenario.js'), 'utf8')
  .replaceAll('__EMAIL__', owner.email)
  .replaceAll('__PASSWORD__', owner.password)
  .replaceAll('__BROWSE_AFTER_MS__', String(browseAfterMs))
  .replaceAll('__DWELL_MS__', String(DWELL_MS));
const scenarioFile = join(dataDir, 'scenario.generated.js');
writeFileSync(scenarioFile, scenario);

function memOf(pid) {
  try {
    const text = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
    const kb = (k) => Number(new RegExp(`^${k}:\\s+(\\d+) kB`, 'm').exec(text)?.[1] ?? 0);
    return { pss: kb('Pss'), rss: kb('Rss') };
  } catch {
    return { pss: 0, rss: 0 };
  }
}
const sum = (pidList) =>
  pidList.map(memOf).reduce((a, m) => ({ pss: a.pss + m.pss, rss: a.rss + m.rss, n: a.n + 1 }), { pss: 0, rss: 0, n: 0 });
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const mb = (kb) => Math.round(kb / 1024);

async function samplePhase(clientPids) {
  const samples = [];
  for (let i = 0; i < SAMPLES; i++) {
    const stack = markedPids(dataDir);
    const client = clientPids().filter((p) => !stack.includes(p));
    samples.push({ stack: sum(stack), client: sum(client) });
    if (i < SAMPLES - 1) await sleep(SAMPLE_GAP_MS);
  }
  const pick = (k, f) => median(samples.map((s) => s[k][f]));
  return {
    stackPssKb: pick('stack', 'pss'),
    clientPssKb: pick('client', 'pss'),
    totalPssKb: median(samples.map((s) => s.stack.pss + s.client.pss)),
    stackRssKb: pick('stack', 'rss'),
    clientRssKb: pick('client', 'rss'),
    stackProcs: samples.at(-1).stack.n,
    clientProcs: samples.at(-1).client.n,
  };
}

async function waitEvent(events, name, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const e = events().find((x) => x.event === name);
    if (e) return e;
    await sleep(500);
  }
  throw new Error(`no "${name}" from the scenario in ${timeoutMs / 1000} s; got ${JSON.stringify(events())}`);
}

async function shellRun() {
  rmSync(join(dataDir, 'webview'), { recursive: true, force: true }); // fresh profile, like the browser arm
  const probeLog = join(dataDir, 'logs/probe.jsonl');
  rmSync(probeLog, { force: true });
  const shell = launch({ binary: shellBinary, dataDir, portBase, args: [], env: { ALAMEEN_DESKTOP_PROBE: scenarioFile }, logName: 'measure' });
  const events = () => (existsSync(probeLog) ? readFileSync(probeLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  try {
    await waitPhase(dataDir, shell.pid, (p) => isReady(p) || isFailed(p), 15 * 60_000);
    return await scenarioRun(events, () => descendants(shell.pid));
  } finally {
    await stopShell(shell, dataDir);
  }
}

async function chromiumRun() {
  const require = createRequire(join(REPO_ROOT, 'package.json'));
  const { chromium } = require('playwright');
  const backend = launch({ binary, dataDir, portBase, logName: 'measure' });
  const profile = join(dataDir, 'tmp/chromium-profile');
  rmSync(profile, { recursive: true, force: true });
  let context;
  try {
    await waitPhase(dataDir, backend.pid, (p) => isReady(p) || isFailed(p), 15 * 60_000);
    // Same display and window as the shell arm: Wayland, our class's window rule (headless output, 1280x800).
    context = await chromium.launchPersistentContext(profile, {
      headless: false, viewport: { width: 1280, height: 800 }, args: ['--ozone-platform=wayland', `--class=${CHROMIUM_CLASS}`],
    });
    const events = [];
    await context.exposeBinding('__alameenReport', (_, payload) => events.push(payload));
    await context.addInitScript({ content: `addEventListener('load', () => { ${scenario} });` });
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(`http://localhost:${portBase + 1}/`);
    const browserPids = () =>
      pids()
        .filter((p) => cmdline(p).includes(profile) && !cmdline(p).includes('--type='))
        .flatMap(descendants);
    const result = await scenarioRun(() => events, browserPids);
    result.screenshot = join(outDir, 'chromium-signed-in.png');
    await page.screenshot({ path: result.screenshot });
    return result;
  } finally {
    await context?.close();
    await stopShell(backend, dataDir);
  }
}

async function scenarioRun(events, clientPids) {
  const signedIn = await waitEvent(events, 'signed-in', 180_000);
  if (!signedIn.ok) throw new Error(`sign-in not proven: ${JSON.stringify(signedIn)}`);
  const loaded = events().find((e) => e.event === 'loaded');
  await sleep(Math.max(0, signedIn.at + IDLE_MS - Date.now()));
  const idle = await samplePhase(clientPids);
  await waitEvent(events, 'browse-done', 5 * 60_000);
  await sleep(SETTLE_MS);
  const browsing = await samplePhase(clientPids);
  return { signedIn, ipc: loaded?.ipc, idle, browsing, browseDone: events().find((e) => e.event === 'browse-done') };
}

function versions() {
  const run = (cmd, args) => {
    try {
      return execFileSync(cmd, args, { encoding: 'utf8' }).trim().split('\n')[0];
    } catch {
      return null;
    }
  };
  return {
    gitSha: run('git', ['-C', REPO_ROOT, 'rev-parse', 'HEAD']),
    node: process.version,
    postgres: run('postgres', ['--version']),
    valkey: run('redis-server', ['--version']),
    webkit2gtk: run('pkg-config', ['--modversion', 'webkit2gtk-4.1']),
    playwright: JSON.parse(readFileSync(join(REPO_ROOT, 'node_modules/playwright-core/package.json'), 'utf8')).version,
  };
}

function machine() {
  const ours = new Set(markedPids(dataDir));
  const other = (c) => pids().filter((p) => exeName(p) === c && !ours.has(p)).length;
  return {
    otherNodeProcs: other('node'),
    otherPostgresProcs: other('postgres'),
    freeMemMb: Math.round(freemem() / 2 ** 20),
    availableMemMb: Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync('/proc/meminfo', 'utf8'))[1]) >> 10,
    totalMemMb: Math.round(totalmem() / 2 ** 20),
  };
}

if (!existsSync(binary)) {
  console.error(`no probe build at ${binary}: build it with --features probe (see README)`);
  process.exit(2);
}
if (!process.env.HYPRLAND_INSTANCE_SIGNATURE || !process.env.WAYLAND_DISPLAY) {
  console.error('measure-ram draws both arms on a headless Hyprland output: run it inside a Hyprland session');
  process.exit(2);
}
// Both arms' windows go to a headless output, floating at 1280x800, so nothing shows on the user's screen
// and both clients render the same size. The shell's window class comes from a link named after it.
const SHELL_CLASS = 'alameen-desktop-measure';
const CHROMIUM_CLASS = 'alameen-measure-chromium';
const SIZE = ', float = true, size = { 1280, 800 }';
const output = await headlessOutput('ALAMEEN-MEASURE', [{ cls: SHELL_CLASS, extra: SIZE }, { cls: CHROMIUM_CLASS, extra: SIZE }]);
mkdirSync(join(dataDir, 'tmp'), { recursive: true });
const shellBinary = linkAs(binary, join(dataDir, 'tmp'), SHELL_CLASS);
process.on('exit', () => output.remove());
const out = {
  measuredAt: new Date().toISOString(),
  unit: 'PSS from /proc/<pid>/smaps_rollup, kB; RSS beside it',
  heaps: { serverMb: 1024, workerMb: 768, pgSharedBuffersMb: 128, valkeyMaxmemoryMb: 128 },
  scenario: { idleMs: IDLE_MS, samples: SAMPLES, sampleGapMs: SAMPLE_GAP_MS, dwellMs: DWELL_MS, settleMs: SETTLE_MS },
  versions: versions(),
  // Both clients draw on the same headless output; the compositor's own memory is in neither arm.
  display: `wayland ${process.env.WAYLAND_DISPLAY}, headless Hyprland output ALAMEEN-MEASURE, windows floating at 1280x800`,
  machineBefore: machine(),
  arms: {},
};
for (const arm of ARMS) {
  out.arms[arm] = [];
  for (let i = 0; i < RUNS; i++) {
    console.log(`${arm} run ${i + 1}/${RUNS}`);
    const r = arm === 'shell' ? await shellRun() : await chromiumRun();
    r.machine = machine();
    out.arms[arm].push(r);
    console.log(`  idle total ${mb(r.idle.totalPssKb)} MB (stack ${mb(r.idle.stackPssKb)}, client ${mb(r.idle.clientPssKb)}); browsing total ${mb(r.browsing.totalPssKb)} MB`);
  }
}
out.machineAfter = machine();

// Summary: median and min-max of 3 runs per arm and phase. The stack subtotal must agree across arms within
// 10%, else the run measured something other than the client and is void.
const rows = [];
const summary = {};
for (const [arm, runs] of Object.entries(out.arms)) {
  for (const phase of ['idle', 'browsing']) {
    const pick = (k) => runs.map((r) => r[phase][k]);
    const stat = (k) => ({ median: mb(median(pick(k))), min: mb(Math.min(...pick(k))), max: mb(Math.max(...pick(k))) });
    const s = { stack: stat('stackPssKb'), client: stat('clientPssKb'), total: stat('totalPssKb') };
    summary[`${arm}/${phase}`] = s;
    const f = (x) => `${x.median} (${x.min}-${x.max})`;
    rows.push(`| ${arm} | ${phase} | ${f(s.stack)} | ${f(s.client)} | ${f(s.total)} |`);
  }
}
const stacks = Object.entries(summary).map(([k, s]) => [k, s.stack.median]);
const lo = Math.min(...stacks.map(([, v]) => v));
const hi = Math.max(...stacks.map(([, v]) => v));
out.summary = summary;
out.valid = hi <= lo * 1.1;
out.validity = `stack subtotal medians ${lo}-${hi} MB across arms and phases: ${out.valid ? 'within' : 'NOT within'} 10%`;
writeFileSync(join(outDir, 'ram.json'), JSON.stringify(out, null, 2));
const md = [
  '# Al-Amin desktop: RAM of the whole stack, shell vs browser (measured)',
  '',
  `PSS in MB, median of ${RUNS} runs (min-max). Measured ${out.measuredAt} at ${out.versions.gitSha?.slice(0, 8)}.`,
  `${out.validity}.`,
  '',
  '| arm | phase | stack | client | total |',
  '|---|---|---|---|---|',
  ...rows,
  '',
  `Heaps: server ${out.heaps.serverMb} MB, worker ${out.heaps.workerMb} MB, shared_buffers ${out.heaps.pgSharedBuffersMb} MB, Valkey maxmemory ${out.heaps.valkeyMaxmemoryMb} MB.`,
  `Versions: ${Object.entries(out.versions).map(([k, v]) => `${k} ${v}`).join('; ')}.`,
  `Display: ${out.display}. Invariant 7 probe in the shell: ${out.arms.shell?.[0]?.ipc ?? 'n/a'}.`,
  `Machine before: ${JSON.stringify(out.machineBefore)}. Other node and postgres processes share library pages and lower PSS.`,
  'Stack = every process with the instance marker (postgres, its backends, Valkey, server, worker, front server).',
  'Client = the shell and its WebKit processes, or Chromium\'s process tree. Idle = 60 s after a proven sign-in;',
  'browsing = after People, Companies, Opportunities, Tasks and one person record (10 s each), settled 30 s.',
  'The Property list is not in this stack: the alameen app install (app.sh) is PR 2.',
  '',
].join('\n');
writeFileSync(join(outDir, 'ram.md'), md);
console.log(md);
