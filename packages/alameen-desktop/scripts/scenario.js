// The measured scenario, run inside the front page by both arms of measure-ram.mjs: the shell evaluates it
// through the `probe` seam, Chromium through Playwright. It signs in through the real form, proves it
// (password field gone and a signed-in-only element present), waits, then browses with in-app (SPA)
// navigation. Reports go to window.__alameenReport when the harness provides it, else to document.title,
// which the shell's probe seam writes to <data>/logs/probe.jsonl.
//
// Placeholders filled by the harness: __EMAIL__, __PASSWORD__, __BROWSE_AFTER_MS__, __DWELL_MS__.
(() => {
  if (window.__alameenScenario) return;
  window.__alameenScenario = true;
  const EMAIL = '__EMAIL__';
  const PASSWORD = '__PASSWORD__';
  const BROWSE_AFTER_MS = Number('__BROWSE_AFTER_MS__');
  const DWELL_MS = Number('__DWELL_MS__');

  const report = (event, data = {}) => {
    const payload = { event, at: Date.now(), path: location.pathname, ...data };
    if (window.__alameenReport) window.__alameenReport(payload);
    else document.title = 'alameen-probe:' + JSON.stringify(payload);
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (sel) => document.querySelector(sel);
  const setValue = (input, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const signedIn = () => !$('input[type="password"]') && !!$('a[href*="/objects/"]');
  const navigate = (path) => {
    history.pushState({}, '', path);
    dispatchEvent(new PopStateEvent('popstate'));
  };
  const ipc = async () => {
    // Invariant 7 as accepted: the front origin has no capability, so any invoke must be refused.
    const internals = window.__TAURI_INTERNALS__;
    if (!internals) return 'no __TAURI_INTERNALS__';
    try {
      await internals.invoke('stack_state');
      return 'INVOKE ALLOWED';
    } catch (e) {
      return 'refused: ' + String(e).slice(0, 160);
    }
  };

  (async () => {
    report('loaded', { ipc: await ipc() });
    const until = Date.now() + 120_000;
    while (!signedIn() && Date.now() < until) {
      // First sign-in onboarding (e.g. "sync your emails"): take the skip link.
      const skip = [...document.querySelectorAll('button, a, [role="button"], div')].find(
        (el) => el.children.length === 0 && /^(المتابعة بدون مزامنة|Continue without sync|Skip|تخطي|تخطى)$/.test(el.textContent.trim()),
      );
      if (skip && location.pathname !== '/' && !location.pathname.startsWith('/welcome')) {
        skip.click();
        await sleep(1500);
        continue;
      }
      const password = $('input[type="password"]');
      const email = $('form input:not([type="password"])');
      const submit = $('form button[type="submit"]') ?? [...document.querySelectorAll('button')].find((b) => /email|البريد/i.test(b.textContent));
      if (password && !password.value) setValue(password, PASSWORD);
      else if (email && !email.value) setValue(email, EMAIL);
      if (submit && !submit.disabled) submit.click();
      await sleep(1500);
    }
    const ok = signedIn();
    const workspaceName = document.querySelector('[data-testid="workspace-dropdown"], nav')?.textContent?.slice(0, 80);
    report('signed-in', {
      ok,
      passwordField: !!$('input[type="password"]'),
      navLinks: document.querySelectorAll('a[href*="/objects/"]').length,
      dir: getComputedStyle(document.body).direction,
      htmlDir: document.documentElement.dir,
      lang: document.documentElement.lang,
      workspaceName,
    });
    if (!ok) return;
    await sleep(BROWSE_AFTER_MS);
    report('browse-start');
    for (const path of ['/objects/people', '/objects/companies', '/objects/opportunities', '/objects/tasks']) {
      navigate(path);
      await sleep(DWELL_MS);
    }
    navigate('/objects/people');
    await sleep(3000);
    const record = $('a[href*="/object/person/"]');
    if (record) {
      record.click();
      await sleep(DWELL_MS);
    }
    report('browse-done', { openedRecord: !!record });
  })();
})();
