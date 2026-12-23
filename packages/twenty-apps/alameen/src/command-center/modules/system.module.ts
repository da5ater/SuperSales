import { reconnect } from 'src/connections/reconnect';
import { LOGIC_FUNCTION_CONNECTIONS } from 'src/ids';
import { defineModule, job } from 'src/command-center/contract';

// What runs outside Twenty: the box's timers and the desktop shell's sidecars, as src/command-center/processes.ts
// finds them. None of them writes a jobRun row yet; one that does writes the same shape through the REST API under
// its job key here (README, Running now). The group watcher is the groups module's job; Vivia's chat, not yet built, is registered
// when it lands. Also the module that owns the tracker's and the kill switches' own writes.
export const system = defineModule({
  id: 'system',
  label: 'النظام',
  pulse: 'private',
  events: {},
  commands: {},
  decisions: { 'session.reconnect': reconnect },
  reactions: {},
  // The box's nightly backup will write its jobRun row through the REST API under system.backup (README); until
  // it does, it reads مش معروف.
  health: { jobs: { connectionsDaily: { quietMinutes: 1560 }, backup: { quietMinutes: 1560 } } },
  switches: {},
  // The sidecars run as long as the desktop app does, so a card for each would never leave: hidden.
  jobs: {
    connectionsDaily: job('فحص الاتصالات', { function: LOGIC_FUNCTION_CONNECTIONS.daily }),
    backup: job('النسخة الاحتياطية بالليل', { process: 'box:alameen-backup' }, { heartbeatSeconds: 600 }),
    desktopPostgres: job('قاعدة البيانات على الجهاز', { process: 'desktop:postgres' }, { lane: 'hidden' }),
    desktopRedis: job('ريديس على الجهاز', { process: 'desktop:redis' }, { lane: 'hidden' }),
    desktopServer: job('السيرفر على الجهاز', { process: 'desktop:server' }, { lane: 'hidden' }),
    desktopWorker: job('الوركر على الجهاز', { process: 'desktop:worker' }, { lane: 'hidden' }),
    desktopFront: job('الواجهة على الجهاز', { process: 'desktop:front' }, { lane: 'hidden' }),
    desktopLoopback: job('قفل السيرفر على الجهاز بس', { process: 'desktop-sidecar:loopback.cjs' }, { lane: 'hidden' }),
  },
  writes: [
    'jobRun.*', // src/running: the tracker's row per job, and the stop route; src/health: a switch's in-flight stop
    'opsSwitch.*', // src/health: the switch route, one row per switch
  ],
});
