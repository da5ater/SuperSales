// Shared by verify.mjs and measure-ram.mjs: launch the shell, read its stack.json, find our processes.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = resolve(PACKAGE_DIR, '../..');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function defaultBinary() {
  const release = join(PACKAGE_DIR, 'src-tauri/target/release/alameen-desktop');
  return existsSync(release) ? release : join(PACKAGE_DIR, 'src-tauri/target/debug/alameen-desktop');
}

export const portsOf = (base) => ({ server: base, front: base + 1, pg: base + 32, redis: base + 79 });

// One shell process with its own data dir and port block. `args` is ['--backend-only'] for a headless stack.
export function launch({ binary, dataDir, portBase, args = ['--backend-only'], env = {}, logName = 'launch' }) {
  const out = openSync(join(dataDir, `${logName}.out`), 'a');
  const child = spawn(binary, args, {
    env: {
      ...process.env,
      ALAMEEN_DESKTOP_DATA_DIR: dataDir,
      ALAMEEN_DESKTOP_PORT_BASE: String(portBase),
      ALAMEEN_REPO: REPO_ROOT,
      // The test shells never start the Facebook group watcher on their own.
      ALAMEEN_DESKTOP_GROUP_WATCHER: '0',
      ...env,
    },
    stdio: ['ignore', out, out],
  });
  child.exited = new Promise((r) => child.on('exit', (code, signal) => r({ code, signal })));
  return child;
}

export function readStack(dataDir) {
  try {
    return JSON.parse(readFileSync(join(dataDir, 'stack.json'), 'utf8'));
  } catch {
    return null;
  }
}

// Waits until stack.json, written by the shell `pid`, shows a phase `pred` accepts. Throws at once when the
// shell is gone (e.g. a second launch that handed over to a running shell and exited), so no wait outlives it.
export async function waitPhase(dataDir, pid, pred, timeoutMs) {
  const until = Date.now() + timeoutMs;
  let last;
  while (Date.now() < until) {
    const s = readStack(dataDir);
    if (s && s.shell_pid === pid) {
      last = s;
      if (pred(s.phase)) return s;
      if (isFailed(s.phase)) throw new Error(`stack Failed: ${JSON.stringify(s.phase.detail)}`);
    }
    if (!alive(pid)) throw new Error(`shell ${pid} exited; last phase: ${JSON.stringify(last?.phase)}`);
    await sleep(250);
  }
  throw new Error(`timed out waiting for a phase; last: ${JSON.stringify(last?.phase)}`);
}

export const isReady = (p) => p?.phase === 'Ready';
export const isFailed = (p) => p?.phase === 'Failed';

export const sidecarPid = (stack, id) => stack.sidecars.find((s) => s.id === id)?.pid ?? null;

export function procStat(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { state: rest[0], ppid: Number(rest[1]), startTime: rest[19] };
  } catch {
    return null;
  }
}

export function alive(pid) {
  const s = procStat(pid);
  return s !== null && s.state !== 'Z' && s.state !== 'X';
}

export const pids = () => readdirSync('/proc').filter((d) => /^\d+$/.test(d)).map(Number);

const uid = process.getuid();
function ownedBy(pid) {
  try {
    return Number(/^Uid:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) === uid;
  } catch {
    return false;
  }
}

function environHas(pid, entry) {
  try {
    return readFileSync(`/proc/${pid}/environ`).toString('utf8').split('\0').includes(entry);
  } catch {
    return false;
  }
}

export const instanceId = (dataDir) => readFileSync(join(dataDir, 'instance-id'), 'utf8').trim();

function cwdOf(pid) {
  try {
    return readlinkSync(`/proc/${pid}/cwd`);
  } catch {
    return '';
  }
}

export const SIDECAR_EXES = ['postgres', 'redis-server', 'valkey-server', 'node'];

// Every live process of our uid that belongs to this data dir's stack, by the shell's own rule (orphans.rs):
// it carries exactly the instance marker, or it is a sidecar binary working inside the data dir (postgres
// backends rewrite their environ). A terminal or pager the user left in <data>/logs is neither.
export function markedPids(dataDir) {
  if (!existsSync(join(dataDir, 'instance-id'))) return [];
  const entry = `ALAMEEN_DESKTOP_INSTANCE=${instanceId(dataDir)}`;
  const root = realpathSync(dataDir);
  const inside = (p) => {
    const cwd = cwdOf(p);
    return cwd === root || cwd.startsWith(`${root}/`);
  };
  const unmarkedSidecar = (p) => inside(p) && SIDECAR_EXES.includes(exeName(p));
  return pids().filter((p) => p !== process.pid && ownedBy(p) && alive(p) && (environHas(p, entry) || unmarkedSidecar(p)));
}

export function descendants(root) {
  const children = new Map();
  for (const p of pids()) {
    const s = procStat(p);
    if (s) children.set(s.ppid, [...(children.get(s.ppid) ?? []), p]);
  }
  const out = [];
  const walk = (p) => {
    out.push(p);
    for (const c of children.get(p) ?? []) walk(c);
  };
  walk(root);
  return out.filter(alive);
}

// The executable's name (node 24 renames its main thread, so /proc/<pid>/comm says "MainThread").
export function exeName(pid) {
  try {
    return basename(readlinkSync(`/proc/${pid}/exe`));
  } catch {
    return '';
  }
}

export function cmdline(pid) {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' ');
  } catch {
    return '';
  }
}

export async function waitGone(pidList, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (pidList.every((p) => !alive(p))) return true;
    await sleep(200);
  }
  return pidList.every((p) => !alive(p));
}

// Stops a shell through its quit path and waits for it and every marked process to be gone.
export async function stopShell(child, dataDir, timeoutMs = 70_000) {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  const result = await Promise.race([child.exited, sleep(timeoutMs).then(() => null)]);
  return { result, leftovers: markedPids(dataDir) };
}

// Hyprland: a headless output whose workspace takes the windows of the given classes (window rules), so test
// windows never show on the user's screen. GTK takes the Wayland app id from the executable's name, so a
// link named after the class gives the shell its own app id. The rules stay until Hyprland reloads its
// config; they only match these test classes.
export const hypr = (...args) => execFileSync('hyprctl', args, { encoding: 'utf8' });
export function hyprEval(lua) {
  const out = hypr('eval', lua).trim();
  if (out !== 'ok') throw new Error(`hyprctl eval ${lua}: ${out}`);
}
export const clientsOf = (cls) => JSON.parse(hypr('clients', '-j')).filter((c) => c.class === cls);
export async function headlessOutput(name, rules) {
  if (!JSON.parse(hypr('monitors', '-j')).some((m) => m.name === name)) hypr('output', 'create', 'headless', name);
  await sleep(1000);
  const ws = JSON.parse(hypr('monitors', '-j')).find((m) => m.name === name).activeWorkspace.id;
  for (const { cls, extra = '' } of rules) hyprEval(`hl.window_rule({ match = { class = "^${cls}$" }, workspace = "${ws} silent"${extra} })`);
  return {
    ws,
    remove() {
      try {
        hypr('output', 'remove', name);
      } catch {}
    },
  };
}
export function linkAs(binary, dir, name) {
  const link = join(dir, name);
  rmSync(link, { force: true });
  symlinkSync(binary, link);
  return link;
}
