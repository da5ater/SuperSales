import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { appUid } from '../../../alameen/dev/app-id.mjs';
import { OURS, TEST, untilServer, workspaceApi } from './api.mjs';
import { png, SAMPLE_LISTING } from './listing-media.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const original = 'شقة وسط البلدة';
const correction = 'شقة وسط البلد';
const field = (page, id) => page.getByTestId(`media-${id}`);
const active = (state) => state.cuts.find((cut) => cut.id === state.selected);
const path = '/marketing-media';

const clip = (seconds) => {
  const dir = mkdtempSync(join(tmpdir(), 'verify-cut-'));
  try {
    const file = join(dir, 'clip.mp4');
    execFileSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', `color=c=0x${randomBytes(3).toString('hex')}:s=720x1280:r=30`,
      '-f', 'lavfi', '-i', 'sine=frequency=500:sample_rate=48000', '-vf', 'drawbox=x=40:y=40:w=80:h=80:color=white:t=fill:enable=gte(t\\,2)',
      '-t', String(seconds), '-threads', '2', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', file,
    ]);
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const inspect = (bytes) => {
  const dir = mkdtempSync(join(tmpdir(), 'verify-preview-'));
  try {
    const file = join(dir, 'preview.mp4');
    writeFileSync(file, bytes);
    return JSON.parse(execFileSync('ffprobe', [
      '-loglevel', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file,
    ]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const session = async (browser, account, { FRONT, SERVER, zw }, errors) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(20000);
  page.on('pageerror', (error) => errors.push(error.name));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push('console error');
  });
  page.on('response', (response) => {
    const { origin, pathname } = new URL(response.url());
    if (response.status() >= 400 && [FRONT, SERVER].includes(origin)) errors.push(`${response.status()} ${pathname}`);
  });
  await page.goto(`${FRONT}/welcome`);
  await page.getByPlaceholder(zw('البريد الإلكتروني')).fill(account.email);
  await page.getByRole('button', { name: 'استمر', exact: true }).click();
  const password = page.getByPlaceholder(zw('كلمة السر'));
  await password.fill(account.password);
  await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).click();
  await password.waitFor({ state: 'hidden' });
  await page.locator('a[href^="/page/"]').filter({ hasText: 'اليوم' }).first().waitFor();
  await page.locator('html[lang="ar-SA"][dir="rtl"]').waitFor();
  return page;
};

export const mediaRevisionSteps = (env, calendar) => [{
  name: calendar ? 'release-calendar' : 'media-revisions',
  async run({ page }) {
    const { SERVER, DEV, FRONT, shot } = env;
    const { graphql, route, signIn, metadata, removeEventsAbout, untilSaved } = workspaceApi(env);
    const accounts = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours;
    const campaignId = randomUUID();
    const ids = new Set();
    const tabs = [];
    const errors = [];
    const gql = (query, variables) => graphql(OURS, query, variables);
    const request = (action, fields = {}, seat = 'owner') => route(path, { campaignId, action, ...fields }, seat);
    const list = async () => {
      const result = await request('list');
      assert.ok(result.ok, `Cannot open shoot: ${result.reason}`);
      return result.state;
    };
    const upload = async (name, bytes, video) => {
      const label = `${name}.${video ? 'mp4' : 'png'}`;
      const form = new FormData();
      form.append('operations', JSON.stringify({
        query: 'mutation($file: Upload!, $field: String!) { uploadFilesFieldFileByUniversalIdentifier(file: $file, fieldMetadataUniversalIdentifier: $field) { id } }',
        variables: { file: null, field: appUid('media.file') },
      }));
      form.append('map', JSON.stringify({ 0: ['variables.file'] }));
      form.append('0', new Blob([bytes], { type: video ? 'video/mp4' : 'image/png' }), label);
      const res = await fetch(`${SERVER}/metadata`, {
        method: 'POST', headers: { authorization: `Bearer ${await signIn('owner')}`, 'x-apollo-operation-name': 'upload' }, body: form,
      });
      const body = await res.json();
      assert.ok(body.data?.uploadFilesFieldFileByUniversalIdentifier?.id, `Upload failed: ${name}`);
      return [{ fileId: body.data.uploadFilesFieldFileByUniversalIdentifier.id, label }];
    };
    const fixture = async (label, bytes, durationSeconds = null, stage = 'RAW') => {
      const id = randomUUID();
      ids.add(id);
      const name = `${label} ${campaignId.slice(0, 8)}`;
      const file = await upload(name, bytes, !!durationSeconds);
      await gql('mutation($data: MediaCreateInput!) { createMedia(data: $data) { id } }', {
        data: { id, name, file, listingId: SAMPLE_LISTING, visibility: 'INTERNAL', stage, kind: durationSeconds ? 'VIDEO' : 'PHOTO', durationSeconds },
      });
      return id;
    };
    let keyApp;
    let changedKey = false;
    const setKey = (value) => metadata(OURS, 'mutation($v: String!, $a: UUID!) { updateOneApplicationVariable(key: "MEDIA_APPROVAL_KEY", value: $v, applicationId: $a) }', { v: value, a: keyApp });
    const prepare = async () => {
      const apps = (await metadata(OURS, '{ findManyApplications { id name } }')).findManyApplications;
      const appId = apps.find((app) => app.name === 'عقارات الأمين').id;
      const app = (await metadata(OURS, `{ findOneApplication(id: "${appId}") { applicationVariables { key value } } }`)).findOneApplication;
      const key = app.applicationVariables.find((v) => v.key === 'MEDIA_APPROVAL_KEY');
      assert.ok(key && (!key.value || key.value === '********'), 'Use a disposable workspace with an empty approval key');
      keyApp = appId;
      const { board } = await route('/marketing-campaigns', { action: 'list' }, 'owner');
      assert.equal(board.listings.find((listing) => listing.id === SAMPLE_LISTING)?.name, 'بيع شقة وسط البلد (عينة)');
      const created = await route('/marketing-campaigns', {
        action: 'create', id: campaignId, listingId: SAMPLE_LISTING, assigneeId: board.members[0].id,
        dueDate: board.today, blocker: `مراجعة الترجمة ${campaignId.slice(0, 8)}`,
      }, 'owner');
      assert.ok(created.ok, `Cannot create shoot: ${created.reason}`);
    };
    const denied = async (params) => {
      for (const seat of ['agent', 'outsider']) {
        for (const action of ['list', 'preview', 'approve']) {
          const result = await request(action, action === 'list' ? {} : params, seat);
          assert.ok(!result.ok && result.reason === 'forbidden', `${seat} could reach ${action}`);
        }
      }
      const anon = await fetch(`${SERVER}/s${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'preview', campaignId, ...params }),
      });
      assert.ok([401, 403].includes(anon.status), `Anonymous preview returned ${anon.status}`);
      const result = await graphql(TEST, `{ marketingCampaigns(filter: { id: { eq: "${campaignId}" } }) { totalCount } }`);
      assert.equal(result.marketingCampaigns.totalCount, 0);
    };
    const open = async (tab) => {
      const button = field(tab, `open-${campaignId}`);
      await button.focus();
      await button.and(tab.locator(':focus')).waitFor();
      await tab.keyboard.press('Enter');
    };
    const act = async (tab, control, action, waitingForKey = false) => {
      const button = field(tab, control);
      await button.and(tab.locator(':enabled')).waitFor();
      const response = tab.waitForResponse((r) => new URL(r.url()).pathname.endsWith(path) &&
        r.request().method() === 'POST' && r.request().postDataJSON()?.action === action, { timeout: 120000 });
      const start = Date.now();
      await button.press('Enter');
      const result = await (await response).json();
      if (waitingForKey && result.reason === 'setup') return false;
      assert.ok(result.ok, `${action} failed: ${result.reason}`);
      console.log(`     ${action} via keyboard → server response ${Date.now() - start}ms`);
      return result;
    };
    const save = async (owner, cover, subtitle) => {
      for (const [id, value] of Object.entries({ start: '0.5', end: '3.5', cover: String(cover), subtitle })) {
        await field(owner, id).fill(value);
      }
      const { state } = await act(owner, 'save', 'save');
      assert.equal(active(state).subtitle, subtitle);
      assert.equal(active(state).cover, cover);
      assert.equal(state.approved, null);
      return state;
    };
    const render = async (owner) => {
      const { state } = await act(owner, 'render', 'render');
      const cut = active(state);
      assert.ok(cut.exportId);
      ids.add(cut.exportId);
      assert.equal(state.approved, null);
      await field(owner, 'review').waitFor();
      return state;
    };
    const bytesAt = async (url) => {
      assert.equal(new URL(url).origin, SERVER);
      const response = await fetch(url, { redirect: 'error' });
      assert.ok(response.ok, `Could not read local export (${response.status})`);
      return Buffer.from(await response.arrayBuffer());
    };
    const preview = async (tab, state) => {
      const cut = active(state);
      assert.equal(state.approved, cut.id);
      const { preview } = await act(tab, 'preview', 'preview');
      const { url, ...metadata } = preview;
      assert.deepEqual(metadata, {
        campaignId, listingId: SAMPLE_LISTING, cutId: cut.id, revision: state.revision, exportId: cut.exportId, sha256: cut.sha256,
      });
      await field(tab, 'approved').waitFor();
      assert.equal(await field(tab, 'preview').count(), 0);
      await field(tab, 'refresh').waitFor();
      assert.equal(await field(tab, 'review').count(), 0);
      assert.equal(await tab.getByTestId(/^media-source-/).count(), 0);
      assert.equal(new URL(await field(tab, 'approved').getAttribute('src')).pathname, new URL(url).pathname);
      const bytes = await bytesAt(url);
      assert.equal(sha256(bytes), cut.sha256);
      const probe = inspect(bytes);
      const video = probe.streams.find((s) => s.codec_type === 'video');
      assert.equal(video.width * 16, video.height * 9);
      assert.ok(probe.streams.some((s) => s.codec_type === 'audio'));
      assert.ok(Math.abs(Number(probe.format.duration) - 3) < 0.1);
      console.log(`     Preview ${cut.sha256} (${video.width}×${video.height}, ${probe.format.duration}s, audio, ${bytes.length} bytes)`);
      return { url, bytes };
    };
    const params = (state) => ({ cutId: state.selected, revision: state.revision });
    const unavailable = async (state) => {
      const result = await request('preview', params(state), 'dad');
      assert.ok(!result.ok && !result.preview, 'An unapproved or stale preview escaped');
    };
    const family = process.env.VERIFY_MEDIA_FIXTURES;
    const raw = family ? readFileSync(join(family, 'raw.mp4')) : clip(4);
    const external = family ? readFileSync(join(family, 'external.mp4')) : clip(3);
    try {
      await prepare();
      const first = await fixture('Downtown A', raw, 4);
      const owner = await session(page.context().browser(), accounts.owner, env, errors);
      tabs.push(owner);
      const partner = await session(page.context().browser(), accounts.dad, env, errors);
      tabs.push(partner);
      const record = `${FRONT}/object/marketingCampaign/${campaignId}`;
      if (calendar) {
        const photo = await fixture('صورة جاهزة', png([...randomBytes(3)]), null, 'EDITED');
        const approvalKey = randomBytes(32);
        await setKey(approvalKey.toString('hex'));
        changedKey = true;
        const approveCut = async (bytes, subtitle) => {
          const video = await fixture('Reel', bytes, 3, 'EDITED');
          const edit = { shots: [first], photos: [photo], start: 0, end: 3, cover: 1, subtitle };
          const saved = await request('save', { revision: (await list()).revision, edit });
          assert.ok(saved.ok, saved.reason);
          const linked = await request('export', { revision: saved.state.revision, mediaId: video });
          assert.ok(linked.ok, linked.reason);
          await untilServer('disposable media approval', async () => {
            const result = await request('approve', { ...params(linked.state), sha256: sha256(bytes) });
            if (result.reason === 'setup') return false;
            assert.ok(result.ok && result.state.approved, result.reason);
            return true;
          }, Boolean);
        };
        await approveCut(external, correction);
        const approveSecond = () => approveCut(clip(3), 'جولة في شقة وسط البلد');
        await calendar({ owner, partner, record, campaignId, keyApp, gql, route, metadata, shot, photo, SERVER, approveSecond, approvalKey });
        assert.deepEqual(errors, []);
        return;
      }
      const second = await fixture('Downtown B', clip(4), 4);
      const kitchen = await fixture('المطبخ', png([...randomBytes(3)]));
      const hall = await fixture('الصالة', png([...randomBytes(3)]));
      const imported = await fixture('Returned', external, 3, 'EDITED');
      await untilSaved('medias', first, 'checksum', { checksum: sha256(raw) });
      await untilSaved('medias', imported, 'checksum', { checksum: sha256(external) });
      await owner.goto(record);
      await open(owner);
      const input = field(owner, 'subtitle');
      await input.waitFor();
      assert.equal(await input.evaluate((node) => getComputedStyle(node).direction), 'rtl');
      await owner.locator('bdi').filter({ hasText: 'Downtown A' }).first().waitFor();
      for (const id of [second, first, kitchen, hall]) await field(owner, `add-${id}`).click();
      for (const id of [first, hall]) await field(owner, `up-${id}`).click();
      const video = field(owner, `source-${first}`);
      await video.waitFor();
      if (await video.evaluate((v) => v.canPlayType('video/mp4; codecs="avc1.64001f"'))) {
        await video.press('Space');
        await owner.waitForFunction((id) => document.querySelector(`[data-testid="media-source-${id}"]`).currentTime > 0.2, first);
        await video.press('Space');
        const pick = field(owner, `frame-${first}`);
        const selected = (await pick.locator('bdi').innerText()).split(' ')[0];
        assert.ok(Number(selected) > 0);
        await pick.click();
        await owner.waitForFunction((time) => document.querySelector('[data-testid="media-cover"]')?.value === time,
          selected, { timeout: 5000 });
        console.log('     Played and paused source, selected cover at', selected);
      } else console.log('     H.264 playback unavailable in this browser. Checking cover entry by time.');
      await input.fill('ملغي');
      await input.clear();
      assert.equal(await input.inputValue(), '');
      await shot(owner, 'media-private');
      const draft = await save(owner, 1, original);
      assert.deepEqual(active(draft).shots, [first, second]);
      assert.deepEqual(active(draft).photos, [hall, kitchen]);
      await unavailable(draft);
      const attempt = await request('export', { revision: draft.revision, mediaId: first });
      assert.ok(!attempt.ok, 'A raw asset was accepted as an export');
      const earlier = await render(owner);
      await unavailable(earlier);
      const missing = await request('approve', { ...params(earlier), sha256: active(earlier).sha256 });
      assert.ok(!missing.ok && missing.reason === 'setup', 'Approval needs a configured key');
      await setKey(randomBytes(32).toString('hex'));
      changedKey = true;
      const approved = (await untilServer('the approval key to take effect',
        () => act(owner, 'approve', 'approve', true), Boolean)).state;
      await denied({ ...params(approved), sha256: active(approved).sha256 });
      await owner.getByTestId(`marketing-edit-${campaignId}`).click();
      await owner.getByTestId('marketing-stage').selectOption('EDIT');
      await owner.getByTestId('marketing-save').click();
      await untilSaved('marketingCampaigns', campaignId, 'stage', { stage: 'EDIT' });
      await owner.getByTestId('marketing-save').waitFor({ state: 'hidden' });
      const old = await preview(owner, approved);
      await act(owner, 'refresh', 'list');
      const source = (await list()).media.find((asset) => asset.id === first);
      const guessed = new URL(source.url);
      guessed.search = new URL(old.url).search;
      assert.ok(guessed.pathname !== new URL(old.url).pathname);
      const probe = await fetch(guessed);
      assert.ok([400, 401, 403, 404].includes(probe.status), `Preview credentials reached a private file (${probe.status})`);
      console.log(`     Raw path with preview credentials → ${probe.status}. Anonymous, restricted roles and second workspace excluded.`);
      await partner.goto(record);
      await open(partner);
      await preview(partner, approved);
      await shot(partner, 'media-original-cut');
      await field(owner, 'edit').click();
      await input.fill('تجربة');
      await input.press('Escape');
      await input.waitFor({ state: 'hidden' });
      await field(owner, 'edit').click();
      assert.equal(await input.inputValue(), original);
      await field(owner, `remove-${second}`).click();
      const corrected = await save(owner, 2.5, correction);
      assert.equal(active(corrected).parentId, approved.selected);
      assert.deepEqual(active(corrected).shots, [first]);
      await unavailable(approved);
      await unavailable(corrected);
      assert.ok(!(await request('approve', { ...params(approved), sha256: active(approved).sha256 }, 'dad')).ok, 'The stale operator approved the old cut');
      const revised = await render(owner);
      assert.notEqual(active(revised).sha256, active(approved).sha256);
      const ready = (await act(owner, 'approve', 'approve')).state;
      await partner.reload();
      await open(partner);
      for (const subtitle of [original, correction]) await partner.getByText(subtitle, { exact: true }).first().waitFor();
      await field(partner, 'restore-1').scrollIntoViewIfNeeded();
      await shot(partner, 'media-history');
      const latest = await preview(partner, ready);
      if (family) writeFileSync(join(family, `inline-${campaignId}.mp4`), latest.bytes, { flag: 'wx' });
      await field(partner, 'approved').scrollIntoViewIfNeeded();
      if (await field(partner, 'approved').evaluate((v) => v.canPlayType('video/mp4; codecs="avc1.64001f"'))) {
        await field(partner, 'approved').press('Space');
        await partner.waitForFunction(() => document.querySelector('[data-testid="media-approved"]').currentTime > 0.2);
      }
      await shot(partner, 'media-correction');
      const seen = await list();
      assert.deepEqual(seen.cuts.map(({ subtitle, cover }) => [subtitle, cover]), [[original, 1], [correction, 2.5]]);
      await field(owner, 'edit').click();
      await save(owner, 2.5, correction);
      const returned = (await act(owner, `import-${imported}`, 'export')).state;
      assert.equal(active(returned).sha256, sha256(external));
      assert.equal(returned.approved, null);
      const retry = await request('export', { revision: returned.revision, mediaId: imported });
      assert.ok(retry.ok);
      assert.equal(retry.state.cuts.length, returned.cuts.length);
      assert.equal(retry.state.media.length, returned.media.length);
      const restored = (await act(owner, 'restore-1', 'restore')).state;
      assert.equal(active(restored).sha256, active(approved).sha256);
      assert.equal(active(restored).subtitle, original);
      assert.equal(restored.approved, null);
      await unavailable(restored);
      const restoredApproval = (await act(owner, 'approve', 'approve')).state;
      await partner.reload();
      await open(partner);
      const restoredFile = await preview(partner, restoredApproval);
      assert.equal(sha256(restoredFile.bytes), sha256(old.bytes));
      assert.equal(sha256(await bytesAt((await list()).media.find((m) => m.id === first).url)), sha256(raw));
      await shot(partner, 'media-restored');
      const file = await upload('replacement', clip(3), true);
      await gql('mutation($id: UUID!, $data: MediaUpdateInput!) { updateMedia(id: $id, data: $data) { id } }', {
        id: active(restoredApproval).exportId, data: { file },
      });
      await unavailable(restoredApproval);
      console.log('     Same ID with different bytes lost approval. Restored cut and private original matched their prior bytes.');
      assert.deepEqual(errors, []);
    } catch (error) {
      for (const [i, tab] of tabs.entries()) await shot(tab, `FAIL-media-${i}`).catch(() => {});
      throw error;
    } finally {
      await Promise.allSettled(tabs.map((tab) => tab.close()));
      if (changedKey) await setKey('');
      await gql(`mutation { deleteMarketingCampaigns(filter: { id: { eq: "${campaignId}" } }) { id } }`);
      const filter = `{ id: { in: ${JSON.stringify([...ids])} } }`;
      if (ids.size) await gql(`mutation { destroyMedias(filter: ${filter}) { id } }`);
      await removeEventsAbout([campaignId, ...ids]);
      const remaining = await gql(`{ marketingCampaigns(filter: { id: { eq: "${campaignId}" } }) { totalCount }
        medias(filter: ${filter}) { totalCount } }`);
      assert.equal(remaining.marketingCampaigns.totalCount + remaining.medias.totalCount, 0);
      console.log(`     Removed trial campaign and ${ids.size} media.`);
    }
  },
}];

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'media-revisions', order: 1, steps: mediaRevisionSteps,
  scope: [
    { glob: `${src}/marketing/{media-*,cut-*,render-cut,board,contract}.{ts,tsx}`, why: 'cut history, private assets and campaign contract' },
    { glob: `${src}/front-components/{marketing*,app-route,serialized-value}.{ts,tsx}`, why: 'editor and campaign card' },
    { glob: `${src}/logic-functions/marketing-media.logic-function.ts`, why: 'approval and export preview' },
    { glob: `${src}/objects/{marketing-campaign,media}.object.ts`, why: 'media and campaign revision fields' },
    { glob: `${src}/{posts/specs,posts/mp4-probe,media/shots}.ts`, why: 'MP4 stream and export validation' },
  ],
};
