#!/usr/bin/env node
// Proves the catch-up page headless, the way Mohamed uses it. Run with the stack open (open.sh).
//   STATE=<dir> VIEWER_PORT=<port> node click-all.mjs        (defaults: the live state folder, port 3990)
//   1. Start: the list shows every change newest first, none opened, and the app loads under it, signed in.
//   2. Opening each change in list order: the card shows What changed / Do this / You should see / Why it matters
//      (plus the piece's decisions), every [[name]] became a <bdi class="chip"> and no "[[" is left, the frame is
//      signed in as that change's user on its path (CHECK below shows its screen), the change is in seen.json, and
//      it stays in the list, in place, ticked and dimmed.
//   3. Back through all of them: the active change, the highlighted list row and the app frame follow each step;
//      then Forward once, then the arrow buttons and arrow keys (not while typing in the notes box).
//   4. Notes: typed into a change, saved to notes/, listed by "Copy all notes".
//   5. With everything seen: closing the change collapses the strip, the app still works underneath, a reload
//      stays collapsed, and every change is still listed, ticked.
// seen.json and notes under STATE are put back as they were afterwards.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const STATE = process.env.STATE ?? join(process.env.HOME, '.claude/orchestrate/alameen/current');
const WT = process.env.REPO ?? join(process.env.ALAMEEN ?? join(process.env.HOME, 'Personal/alameen'), '.claude/worktrees/current');
const VIEWER = `http://localhost:${process.env.VIEWER_PORT ?? 3990}`;
process.env.PLAYWRIGHT_BROWSERS_PATH ??= `${process.env.HOME}/.cache/alameen-playwright`;
const { chromium } = createRequire(join(WT, 'package.json'))('playwright');
const SHOTS = join(STATE, 'shots');
rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });
mkdirSync(join(STATE, 'run'), { recursive: true });
const SEEN = join(STATE, 'seen.json');
const SEEN_BACKUP = join(STATE, 'run', 'seen.json.before-click-all');

// A text each change's screen must show once loaded (record names come from seed.mjs).
const CHECK = {
  'B5-1': 'شقة ١٢٠ متر - وسط البلد', 'B5-2': 'بيع شقة وسط البلد', 'B5-3': 'بوست شقة وسط البلد', 'B5-4': 'الضمانات الأربعة',
  'B5-5': 'وسط البلد - دسوق', 'B5-6': 'بيع شقة وسط البلد', 'B5-7': 'بيع أرض مباني', 'B5-8': 'أعلى من السوق',
  'B10-1': 'مكالمات مستحقة', 'B10-2': 'مكالمات مستحقة', 'B10-3': 'مكتب النور للعقارات', 'B10-4': 'مكتب النور للعقارات',
  'B6a-1': 'هالة', 'B6a-2': 'عادل', 'B6a-3': 'هالة', 'B6a-4': 'شقة في وسط البلد أو شارع الجيش', 'B6a-5': 'مطابقات جديدة',
  'B3-1': 'Delta Homes', 'B3-2': 'أحمد', 'B3-3': 'شقة ١٢٠ متر - وسط البلد', 'B3-4': 'العربية', 'B3-5': 'Add New',
  'B17-1': 'كل الأحداث', 'B17-2': 'هالة',
  'B9-1': 'بيع شقة وسط البلد', 'B9-2': 'بيع شقة وسط البلد', 'B9-3': 'مطبخ',
};

const results = [];
const record = (key, ok, detail) => {
  results.push({ key, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${key.padEnd(8)} ${detail}`);
};

// A run that died left Mohamed's seen.json in the backup: put it back before taking a new one.
if (existsSync(SEEN_BACKUP)) copyFileSync(SEEN_BACKUP, SEEN);
if (existsSync(SEEN)) copyFileSync(SEEN, SEEN_BACKUP);
rmSync(SEEN, { force: true });
const NOTES = join(STATE, 'notes');
mkdirSync(NOTES, { recursive: true });
const notesBefore = new Set(readdirSync(NOTES));

const PARTS = ['What changed', 'Do this', 'You should see', 'Why it matters'];
const wait = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 30000 }).then(() => true, () => false);

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 }, locale: 'en-US' });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  // The front's own answer to "who is signed in", per frame load.
  let lastEmail = null;
  page.on('response', async (res) => {
    if (!res.url().endsWith('/metadata') || res.request().method() !== 'POST') return;
    try {
      const m = (await res.text()).match(/"currentUser".*?"email":"([^"]+)"/s);
      if (m) lastEmail = m[1];
    } catch { /* a body that went away */ }
  });
  const frame = page.frameLocator('#frame');
  const shell = () => frame.getByText('Ctrl K', { exact: false }).or(frame.getByText(/خروج من الإعدادات|Exit Settings/)).last();
  const signedIn = async () => {
    await frame.locator('input[type=password]').or(shell()).first().waitFor({ timeout: 45000 }).catch(() => {});
    const problems = [];
    if (await frame.locator('input[type=password]').count()) problems.push('frame shows the password field');
    if (!(await shell().isVisible().catch(() => false))) problems.push('signed-in shell not visible');
    return problems;
  };
  const listed = () => page.$$eval('#list .item', (els) => els.map((el) => el.dataset.key));
  const activeKey = () => page.evaluate(() => state.active?.key ?? null);
  const highlighted = () => page.$$eval('#list .item.active', (els) => els.map((el) => el.dataset.key));
  const frameAt = () => page.evaluate(() => ({ key: document.getElementById('frame').dataset.key, path: document.getElementById('frame').dataset.path }));

  // 1. Nothing seen yet.
  const home = page.waitForResponse((r) => r.url().endsWith('/open'), { timeout: 30000 });
  await page.goto(VIEWER);
  await home;
  const all = await page.evaluate(() => state.changes.map((c) => {
    const e = state.entries[c.entry];
    const sources = [c.label, c.changed, c.do, c.see, c.why, e.title, ...state.entries.filter((x) => x.piece === e.piece).flatMap((x) => x.decisions ?? [])];
    return { key: c.key, label: c.label, user: c.user, url: c.url, merged: Date.parse(e.merged_at) || 0, chips: sources.join('\n').match(/\[\[.+?\]\]/g)?.length ?? 0,
      decisions: state.entries.some((x) => x.piece === e.piece && x.decisions?.length) };
  }));
  const first = await listed();
  const homeProblems = await signedIn();
  if (lastEmail !== 'mohamed@alameen.dev') homeProblems.push(`app signed in as ${lastEmail}`);
  if (!all.length) homeProblems.push('no changes in tabs.json');
  if (first.join() !== all.map((c) => c.key).join()) homeProblems.push('list does not show every change');
  if (all.some((c, i) => i && c.merged > all[i - 1].merged)) homeProblems.push('list order is not newest merge first');
  if (await page.locator('#list .item.seen').count()) homeProblems.push('a change starts opened');
  await page.screenshot({ path: join(SHOTS, '00-start.png') });
  record('start', !homeProblems.length, `${first.length} changes listed newest first (${first.slice(0, 3).join(', ')}...), none opened, app underneath signed in as ${lastEmail}  ${homeProblems.join('; ')}`);

  // 2. Every change, in list order.
  const at = {};
  for (const [i, { key, label, url, chips }] of all.entries()) {
    const problems = [];
    lastEmail = null;
    const opened = url ? null : page.waitForResponse((r) => r.url().endsWith('/open'), { timeout: 30000 }).catch(() => null);
    const marked = page.waitForResponse((r) => r.url().includes('/seen/'), { timeout: 30000 }).catch(() => null);
    await page.locator(`#list .item[data-key="${key}"]`).click();
    let body = {};
    if (url) {
      if (!(await wait(page, (k) => document.getElementById('frame').dataset.key === k, key))) problems.push('frame did not follow');
      await page.waitForTimeout(800);
      if (!page.frames().some((f) => f.url().endsWith(url))) problems.push(`frame is not on ${url}`);
    } else {
      const openRes = await opened;
      body = openRes ? await openRes.json().catch(() => ({})) : {};
      if (!openRes?.ok()) problems.push(`/open failed: ${body.error ?? 'no response'}`);
      else {
        problems.push(...(await signedIn()));
        if (CHECK[key] && !(await frame.getByText(CHECK[key], { exact: false }).first().waitFor({ timeout: 25000 }).then(() => true, () => false))) {
          problems.push(`screen does not show "${CHECK[key]}"`);
        }
        await page.waitForTimeout(1200);
        const want = new URL(body.src);
        const now = new URL(page.frames().find((f) => f.url().startsWith(want.origin))?.url() ?? 'about:blank');
        if (now.pathname !== want.pathname) problems.push(`frame on ${now.pathname}, wanted ${want.pathname}`);
        for (const [k, v] of want.searchParams) if (now.searchParams.get(k) !== v) problems.push(`frame lost ${k}=${v}`);
        if (lastEmail !== body.user) problems.push(`front signed in as ${lastEmail}, wanted ${body.user}`);
      }
    }
    await marked;
    at[key] = await frameAt();
    // The card: four parts with their headings and text, decisions after them, every chip isolated.
    const card = await page.evaluate(() => {
      const parts = [...document.querySelectorAll('#active .part:not([hidden])')];
      return { heads: parts.map((p) => p.querySelector('h5').textContent), empty: parts.slice(0, 4).filter((p) => !p.lastElementChild.textContent.trim()).length,
        chips: document.querySelectorAll('#active bdi.chip').length, text: document.getElementById('active').innerText };
    });
    const want = [...PARTS, ...(all[i].decisions ? ['Decisions made without you'] : [])];
    if (card.heads.join('|') !== want.join('|')) problems.push(`card headings are "${card.heads.join(' | ')}"`);
    if (card.empty) problems.push(`${card.empty} card part(s) empty`);
    if (card.chips !== chips) problems.push(`${chips} [[names]] in the record, ${card.chips} chips on the card`);
    if (/\[\[|\]\]/.test(card.text)) problems.push('a [[ ]] is left in the card text');
    // It stays in the list, in place, ticked, and every earlier one too.
    const now = await listed();
    if (now.join() !== first.join()) problems.push('list changed order or size');
    const state_ = await page.$$eval('#list .item', (els) => els.map((el) => [el.dataset.key, el.classList.contains('seen'), !!el.querySelector('.tick'), el.classList.contains('active')]));
    state_.forEach(([k, seenCls, tick, active], j) => {
      if (seenCls !== (j <= i) || tick !== (j <= i)) problems.push(`row ${k} ${j <= i ? 'not' : 'wrongly'} shown opened`);
      if (active !== (j === i)) problems.push(`row ${k} active=${active}`);
    });
    const seen = existsSync(SEEN) ? JSON.parse(readFileSync(SEEN, 'utf8')) : {};
    if (!seen[key]) problems.push('not in seen.json');
    await page.screenshot({ path: join(SHOTS, `${String(i + 1).padStart(2, '0')}-${key}.png`) });
    record(key, !problems.length, `${label}  ${body.user ?? url ?? ''} ${body.path ?? ''}  ${chips} chips  ${problems.join('; ')}`);
  }

  // 3. Back through all of them, then Forward, arrows and buttons.
  const keys = all.map((c) => c.key);
  const followProblems = [];
  const follows = async (key, how) => {
    const ok = await wait(page, (k) => state.active?.key === k && document.getElementById('frame').dataset.key === k, key);
    const hl = await highlighted();
    if (!ok) followProblems.push(`${how}: wanted ${key}, active ${await activeKey()}, frame ${(await frameAt()).key}`);
    else if (hl.join() !== key) followProblems.push(`${how}: list highlights ${hl.join() || 'nothing'}, wanted ${key}`);
    else if ((await frameAt()).path !== at[key].path) followProblems.push(`${how}: frame path ${(await frameAt()).path}, wanted ${at[key].path}`);
    else if (!(await page.evaluate(() => document.querySelectorAll('#list .item.seen').length)) ) followProblems.push(`${how}: opened tabs vanished`);
  };
  for (let j = keys.length - 2; j >= 0; j--) {
    await page.goBack();
    await follows(keys[j], `Back to ${keys[j]}`);
  }
  if ((await page.$$eval('#list .item.seen', (els) => els.length)) !== keys.length) followProblems.push('after Back some changes lost their tick');
  if (keys.length > 1) { await page.goForward(); await follows(keys[1], 'Forward'); }
  if (keys.length > 2) {
    await page.locator('#next').click(); await follows(keys[2], 'next button');
    await page.locator('#prev').click(); await follows(keys[1], 'prev button');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('ArrowRight'); await follows(keys[2], 'ArrowRight');
    await page.keyboard.press('ArrowLeft'); await follows(keys[1], 'ArrowLeft');
    await page.locator('#note').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(500);
    if ((await activeKey()) !== keys[1]) followProblems.push('arrow key moved to another change while typing in the notes box');
  }
  await page.screenshot({ path: join(SHOTS, 'zy-after-back.png') });
  record('history', !followProblems.length, `Back through ${keys.length} changes, Forward, buttons and arrow keys: active change, list row and frame agree, ticks stay  ${followProblems.join('; ')}`);

  // 4. Notes on one change (the last in the list).
  const last = keys[keys.length - 1];
  const noteFile = join(NOTES, `${last}.md`);
  if (!existsSync(noteFile)) {
    await page.locator(`#list .item[data-key="${last}"]`).click();
    await wait(page, (k) => state.active?.key === k, last);
    await page.locator('#note').fill('click-all test note');
    await page.locator('#noteState').getByText('Saved').waitFor({ timeout: 5000 }).catch(() => {});
    const saved = existsSync(noteFile) && readFileSync(noteFile, 'utf8').includes('click-all');
    await page.locator('#copyAll').click();
    const copied = await page.locator('#copyText').inputValue();
    await page.screenshot({ path: join(SHOTS, 'notes-copy-all.png') });
    const inList = copied.includes('#') && copied.includes('click-all');
    await page.keyboard.press('Escape');
    record('notes', saved && inList, `saved to notes/${last}.md: ${saved}; in "Copy all notes": ${inList}`);
  }

  // 5. Everything seen: close the change, and the strip gives the page back to the app.
  const problems = [];
  await page.locator('#closeActive').click();
  await page.waitForTimeout(800);
  if (!(await page.evaluate(() => document.body.classList.contains('collapsed')))) problems.push('strip did not collapse');
  if (!(await page.locator('#pill').isVisible())) problems.push('no way back in (pill) shown');
  await frame.getByText('الناس', { exact: true }).first().click();
  if (!(await frame.getByText('أحمد', { exact: false }).first().waitFor({ timeout: 20000 }).then(() => true, () => false))) problems.push('app underneath: clicking الناس did not list the people');
  await page.screenshot({ path: join(SHOTS, 'zz-collapsed-app-works.png') });
  const reload = page.waitForResponse((r) => r.url().endsWith('/open'), { timeout: 30000 });
  await page.reload();
  await reload;
  await page.waitForTimeout(800);
  if (!(await page.evaluate(() => document.body.classList.contains('collapsed')))) problems.push('not collapsed after a reload');
  problems.push(...(await signedIn()).map((p) => `after reload: ${p}`));
  await page.locator('#pill').click();
  const back = await page.locator('#list .item.seen').count();
  if (back !== all.length) problems.push(`list shows ${back} opened of ${all.length}`);
  await page.screenshot({ path: join(SHOTS, 'zz-show-seen.png') });
  record('collapse', !problems.length, `all seen: strip collapsed, app works underneath, reload stays collapsed, ${back} changes still listed ticked  ${problems.join('; ')}`);
  record('errors', !pageErrors.length, `page errors in the wrapper: ${pageErrors.length} ${pageErrors.slice(0, 3).join(' | ')}`);
} finally {
  await browser.close();
  // Put Mohamed's state back.
  rmSync(SEEN, { force: true });
  if (existsSync(SEEN_BACKUP)) { copyFileSync(SEEN_BACKUP, SEEN); rmSync(SEEN_BACKUP); }
  for (const f of readdirSync(NOTES)) if (!notesBefore.has(f)) rmSync(join(NOTES, f));
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
