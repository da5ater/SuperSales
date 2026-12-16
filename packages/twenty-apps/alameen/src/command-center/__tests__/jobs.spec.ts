import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defineModule, job } from 'src/command-center/contract';
import { contractProblems, jobSpec, switchesCovering, unregisteredJobs, untrackedJobs } from 'src/command-center/jobs';
import { discoverProcesses } from 'src/command-center/processes';
import { trackedFunction, trackedJobOf } from 'src/running/track';

const blank = { label: 'تجربة', pulse: 'private', events: {}, commands: {}, decisions: {}, reactions: {}, health: { jobs: {} }, switches: {}, writes: [] } as const;
const known = defineModule({
  ...blank,
  id: 'known',
  jobs: {
    nightly: job('بالليل', { function: 'fn-nightly' }, { stop: true, heartbeatSeconds: 30 }),
    backup: job('نسخة', { process: 'box:alameen-backup' }, { heartbeatSeconds: 600 }),
    loopback: job('قفل', { process: 'desktop-sidecar:loopback.cjs' }, { lane: 'hidden', heartbeatSeconds: 60 }),
    postgres: job('قاعدة', { process: 'desktop:postgres' }, { lane: 'hidden', heartbeatSeconds: 60 }),
    watcher: job('قراية', { process: 'desktop-job:group-watcher.mjs' }, { stop: true, heartbeatSeconds: 60 }),
  },
});

// A repo with the four places discovery reads, the way the real one has them.
const repo = (extra: (root: string) => void = () => {}) => {
  const root = mkdtempSync(join(tmpdir(), 'alameen-processes-'));
  mkdirSync(join(root, 'alameen/server'), { recursive: true });
  mkdirSync(join(root, 'packages/alameen-desktop/sidecar'), { recursive: true });
  mkdirSync(join(root, 'packages/alameen-desktop/src-tauri/src'), { recursive: true });
  mkdirSync(join(root, 'packages/alameen-desktop/jobs/lib'), { recursive: true });
  writeFileSync(join(root, 'packages/alameen-desktop/jobs/group-watcher.mjs'), '');
  writeFileSync(join(root, 'packages/alameen-desktop/jobs/lib/helper.mjs'), '');
  writeFileSync(join(root, 'alameen/server/box-setup.sh'), "cat >/etc/systemd/system/alameen-backup.service.new <<'UNIT'\ncat >/etc/systemd/system/alameen-backup.timer.new\n");
  writeFileSync(join(root, 'alameen/server/deploy.sh'), 'echo by hand\n');
  writeFileSync(join(root, 'packages/alameen-desktop/sidecar/loopback.cjs'), '');
  writeFileSync(join(root, 'packages/alameen-desktop/src-tauri/src/sidecar.rs'), 'match self {\n  SidecarId::Postgres => "postgres",\n}\n');
  extra(root);
  return root;
};

const nightly = { universalIdentifier: 'fn-nightly', name: 'nightly', cronTriggerSettings: { pattern: '0 3 * * *' } };
const route = { universalIdentifier: 'fn-route', name: 'route' };

describe('background jobs check', () => {
  it('passes when every cron function and found process is one job', () => {
    expect(unregisteredJobs([nightly, route], discoverProcesses(repo()), [known])).toEqual([]);
  });

  it('catches a planted cron function, sidecar file and desktop job that no module registers', () => {
    const planted = { universalIdentifier: 'fn-planted', name: 'planted-cron', cronTriggerSettings: { pattern: '*/5 * * * *' } };
    const root = repo((r) => {
      writeFileSync(join(r, 'packages/alameen-desktop/sidecar/watcher.cjs'), '');
      writeFileSync(join(r, 'packages/alameen-desktop/jobs/sneaky.mjs'), '');
      writeFileSync(join(r, 'packages/alameen-desktop/jobs/quiet.cjs'), '');
    });

    // jobs/lib/helper.mjs is not an entry point, so only the files directly in jobs/ are caught.
    expect(unregisteredJobs([nightly, planted], discoverProcesses(root), [known])).toEqual([
      "function planted-cron runs in the background but no module's jobs register it",
      "process desktop-job:quiet.cjs is started by the repo but no module's jobs register it",
      "process desktop-job:sneaky.mjs is started by the repo but no module's jobs register it",
      "process desktop-sidecar:watcher.cjs is started by the repo but no module's jobs register it",
    ]);
  });

  it('catches a planted timer, a trigger function and a new spawned sidecar', () => {
    const trigger = { universalIdentifier: 'fn-trigger', name: 'on-edit', databaseEventTriggerSettings: { eventName: 'person.updated' } };
    const root = repo((r) => {
      writeFileSync(join(r, 'alameen/server/watch.sh'), 'cat >/etc/systemd/system/alameen-watch.timer <<UNIT\n');
      writeFileSync(join(r, 'packages/alameen-desktop/src-tauri/src/sidecar.rs'), 'SidecarId::Postgres => "postgres",\nSidecarId::Vivia => "vivia",\n');
    });

    expect(unregisteredJobs([nightly, trigger], discoverProcesses(root), [known])).toEqual([
      "function on-edit runs in the background but no module's jobs register it",
      "process box:alameen-watch is started by the repo but no module's jobs register it",
      "process desktop:vivia is started by the repo but no module's jobs register it",
    ]);
  });

  it('catches a job whose function or process is gone, and a function two jobs claim', () => {
    const twice = defineModule({ ...blank, id: 'twice', jobs: { again: job('تاني', { function: 'fn-nightly' }, { heartbeatSeconds: 30 }), gone: job('راح', { process: 'box:old' }, { heartbeatSeconds: 60 }) } });

    expect(unregisteredJobs([nightly], discoverProcesses(repo()), [known, twice])).toEqual([
      'job twice.gone runs process box:old, which nothing in the repo starts',
      'function fn-nightly is registered by 2 jobs: known.nightly, twice.again',
    ]);
    expect(unregisteredJobs([route], [], [known]).filter((line) => line.startsWith('job known.nightly'))).toEqual([
      'job known.nightly runs function fn-nightly, which is not a cron or trigger function of the build',
    ]);
  });

  // The planted "shown but untracked" job: registered, so every check above passes, yet its runs never show.
  it('catches a shown job whose function is not built with trackedFunction, or is built as another job', () => {
    const two = defineModule({ ...blank, id: 'two', jobs: { first: job('أول', { function: 'fn-first' }), second: job('تاني', { function: 'fn-second' }) } });
    const work = async () => 'ok';
    const first = trackedFunction(two, 'first', work);

    expect(untrackedJobs([first, { universalIdentifier: 'fn-second', handler: work }], [two], trackedJobOf)).toEqual([
      'job two.second is shown but its function is not built with trackedFunction',
    ]);
    expect(untrackedJobs([first, { universalIdentifier: 'fn-second', handler: first.handler }], [two], trackedJobOf)).toEqual([
      'job two.second is shown but its function is tracked as two.first',
    ]);
    expect(untrackedJobs([first], [two], trackedJobOf)).toEqual(['job two.second is shown but no logic function file defines fn-second']);
    expect(untrackedJobs([first, trackedFunction(two, 'second', work)], [two], trackedJobOf)).toEqual([]);
  });

  it('fails loudly when a place it scans has moved', () => {
    expect(() => discoverProcesses(mkdtempSync(join(tmpdir(), 'alameen-empty-')))).toThrow(/update PROCESS_SOURCES/);
  });

  it('finds a job by its module.key, and null for one no module declares', () => {
    expect(jobSpec([known], 'known.nightly')).toMatchObject({ label: 'بالليل', stop: true, heartbeatSeconds: 30 });
    expect(jobSpec([known], 'known.gone')).toBeNull();
  });
});

describe('health and switch keys', () => {
  it('passes when every health and switch key names a job of its own module, and each switch job is a function', () => {
    const fine = defineModule({ ...known, health: { jobs: { nightly: { quietMinutes: 1560 }, backup: { quietMinutes: 1560 } } }, switches: { all: { label: 'الكل', jobs: ['nightly'] } } });
    expect(contractProblems([fine])).toEqual([]);
    expect(switchesCovering(fine, 'nightly').map((s) => s.ref)).toEqual(['known.all']);
    expect(switchesCovering(fine, 'backup')).toEqual([]);
  });

  it('catches a health key, a switch job of another module, and a switch over a process', () => {
    const wrong = defineModule({
      ...known,
      health: { jobs: { nightlyy: { quietMinutes: 1560 } } },
      switches: { off: { label: 'وقف', jobs: ['matchNightly', 'backup'] } },
    });
    expect(contractProblems([wrong])).toEqual([
      'health known.nightlyy names no job of known',
      'switch known.off names matchNightly, no job of known',
      'switch known.off names backup, which runs a process, not a logic function',
    ]);
  });
});
