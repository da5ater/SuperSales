import { defineModule, job } from 'src/command-center/contract';

// What runs outside Twenty: the box's timers and the desktop shell's sidecars, as src/command-center/processes.ts
// finds them. None of them writes a jobRun row yet; one that does writes the same shape through the REST API under
// its job key here (README, Running now). Not-yet-built processes (the group watcher, Vivia's chat) are registered
// when they land. Also the module that owns the tracker's own writes.
export const system = defineModule({
  id: 'system',
  label: 'النظام',
  pulse: 'private',
  events: {},
  commands: {},
  decisions: {},
  reactions: {},
  health: { functions: [] },
  // The sidecars run as long as the desktop app does, so a card for each would never leave: hidden.
  jobs: {
    backup: job('النسخة الاحتياطية بالليل', { process: 'box:alameen-backup' }, 600),
    desktopPostgres: job('قاعدة البيانات على الجهاز', { process: 'desktop:postgres' }, 60, { lane: 'hidden' }),
    desktopRedis: job('ريديس على الجهاز', { process: 'desktop:redis' }, 60, { lane: 'hidden' }),
    desktopServer: job('السيرفر على الجهاز', { process: 'desktop:server' }, 60, { lane: 'hidden' }),
    desktopWorker: job('الوركر على الجهاز', { process: 'desktop:worker' }, 60, { lane: 'hidden' }),
    desktopFront: job('الواجهة على الجهاز', { process: 'desktop:front' }, 60, { lane: 'hidden' }),
    desktopLoopback: job('قفل السيرفر على الجهاز بس', { process: 'desktop-sidecar:loopback.cjs' }, 60, { lane: 'hidden' }),
  },
  writes: [
    'jobRun.*', // src/running: the tracker's row per job, and the stop route
  ],
});
