// The splash polls the shell for the stack phase (`stack_state`) and offers `retry` when it failed. These two
// commands are the only IPC the window's capability allows, and only on this bundled page.
const STEPS = [
  ['CleaningLeftovers', 'تنظيف تشغيل سابق'],
  ['Initializing', 'تجهيز البيانات'],
  ['Starting:Postgres', 'تشغيل قاعدة البيانات'],
  ['Starting:Redis', 'تشغيل الطوابير'],
  ['Provisioning', 'إعداد مساحة العمل'],
  ['Starting:Server', 'تشغيل الخادم'],
  ['Starting:Worker', 'تشغيل المهام الخلفية'],
  ['Starting:Front', 'تشغيل الواجهة'],
  ['Provisioning:AppInstall', 'تثبيت تطبيق الأمين'],
  ['Provisioning:Seed', 'تجهيز بيانات البداية'],
  ['Ready', 'جاهز'],
];

const invoke = (cmd) => window.__TAURI_INTERNALS__.invoke(cmd);
const $ = (id) => document.getElementById(id);
let reached = -1;

function key({ phase, detail }) {
  if (phase === 'Starting') return `Starting:${detail}`;
  // AppInstall and Seed have their own lines; every other provisioning step is "إعداد مساحة العمل".
  if (phase === 'Provisioning' && STEPS.some(([k]) => k === `Provisioning:${detail}`)) return `Provisioning:${detail}`;
  return phase;
}

function render(state) {
  const { phase, detail } = state.phase;
  const index = STEPS.findIndex(([k]) => k === key(state.phase));
  if (index >= 0) reached = Math.max(reached, index);
  if (phase === 'CleaningLeftovers') reached = 0;
  $('steps').replaceChildren(
    ...STEPS.map(([, label], i) => {
      const li = document.createElement('li');
      li.textContent = label;
      li.className = i < reached ? 'done' : i === reached ? 'now' : '';
      return li;
    }),
  );
  const failed = phase === 'Failed';
  $('error').classList.toggle('shown', failed);
  if (failed) {
    $('detail').textContent = detail.message + (detail.log ? `\n${detail.log}` : '');
    $('logs').textContent = state.log_dir;
  }
}

async function poll() {
  try {
    render(await invoke('stack_state'));
  } catch (e) {
    $('detail').textContent = String(e);
  }
  setTimeout(poll, 500);
}

$('retry').addEventListener('click', () => {
  reached = -1;
  invoke('retry');
});
poll();
