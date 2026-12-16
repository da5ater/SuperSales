import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The background processes the repo starts outside Twenty, by name, for the jobs check (src/command-center/jobs.ts).
// It scans exactly these, from the repo root:
//   alameen/server/*.sh                           a systemd unit written to /etc/systemd/system/<unit>.service|.timer
//                                                 -> box:<unit> (alameen-backup.timer and its service are one)
//   packages/alameen-desktop/sidecar/*            each file the shell preloads or runs -> desktop-sidecar:<file>
//   packages/alameen-desktop/src-tauri/src/sidecar.rs  each `SidecarId::X => "name"` the supervisor spawns
//                                                 -> desktop:<name>
//   packages/alameen-desktop/jobs/*.{mjs,cjs,js}   each entry point directly in that folder (not lib/, not
//                                                 __tests__/) -> desktop-job:<file>
// So a new timer, sidecar file or spawned sidecar fails CI until a module registers it. A missing place throws:
// a move must update this list, not silently pass. Commands a person runs by hand (deploy.sh, tunnel.sh,
// restore.sh, measure.sh) are not background processes.
export const PROCESS_SOURCES = {
  boxScripts: 'alameen/server',
  desktopSidecars: 'packages/alameen-desktop/sidecar',
  desktopSpawns: 'packages/alameen-desktop/src-tauri/src/sidecar.rs',
  desktopJobs: 'packages/alameen-desktop/jobs',
} as const;

const must = (path: string) => {
  if (!existsSync(path)) throw new Error(`process discovery: ${path} is gone; update PROCESS_SOURCES`);
  return path;
};

export const discoverProcesses = (repoRoot: string): string[] => {
  const box = must(join(repoRoot, PROCESS_SOURCES.boxScripts));
  const units = readdirSync(box)
    .filter((file) => file.endsWith('.sh'))
    .flatMap((file) => [...readFileSync(join(box, file), 'utf8').matchAll(/\/etc\/systemd\/system\/([\w@-]+)\.(?:service|timer)\b/g)].map((m) => `box:${m[1]}`));
  const sidecars = readdirSync(must(join(repoRoot, PROCESS_SOURCES.desktopSidecars))).map((file) => `desktop-sidecar:${file}`);
  const spawns = [...readFileSync(must(join(repoRoot, PROCESS_SOURCES.desktopSpawns)), 'utf8').matchAll(/SidecarId::\w+\s*=>\s*"([\w-]+)"/g)].map((m) => `desktop:${m[1]}`);
  const jobs = readdirSync(must(join(repoRoot, PROCESS_SOURCES.desktopJobs)))
    .filter((file) => /\.(mjs|cjs|js)$/.test(file))
    .map((file) => `desktop-job:${file}`);
  return [...new Set([...units, ...sidecars, ...spawns, ...jobs])].sort();
};
