// Steps for what Vivia answers from (features/listing-media.md): the sample flat listing's فيفيا tab, the
// privacy boundary run against the stack, and the readiness checklist on a probe listing. The sample
// (alameen/dev/seed.mjs) is only read; probes are named per run and removed by cleanup-listing-media.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

import { appUid } from '../../../alameen/dev/app-id.mjs';
import { OURS, untilServer, workspaceApi } from './api.mjs';

// The seed's fixed ids: the flat listing and its media, post and questions.
const sample = (object, row) => `a1a00000-0000-4000-8000-${String(object).padStart(6, '0')}${String(row).padStart(6, '0')}`;
export const SAMPLE_LISTING = sample(3, 1);
// The seed's public photos in shot order, then الترتيب: six 16x16 ones, one per shot, and three 1600x1200 ones
// (the second ريسبشن and أوضة نوم, and الشارع).
const PHOTOS = ['ريسبشن (عينة)', 'ريسبشن ٢ (عينة)', 'أوضة نوم (عينة)', 'أوضة نوم ٢ (عينة)', 'مطبخ (عينة)', 'حمام (عينة)', 'فيو (عينة)', 'الشارع (عينة)', 'العمارة من برة (عينة)'];
const PAPER = 'عقد الشقة (عينة)';
const POST = 'ريل شقة وسط البلد (عينة)';
const QUESTIONS = ['الشقة فيها عداد غاز؟ (عينة)', 'ينفع تقسيط على ٥ سنين؟ (عينة)'];

// A 16x16 PNG of one colour (the seed makes its sample the same way).
export const png = ([r, g, b]) => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(16, 0);
  header.writeUInt32BE(16, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: 16 }, () => Buffer.from([0, ...Array.from({ length: 16 }, () => [r, g, b]).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
};
// Distinct bytes per call: a random colour and a random text chunk the decoder ignores.
const randomPng = () => {
  const image = png([...randomBytes(3)]);
  const text = Buffer.from(`tEXtprobe\0${randomBytes(8).toString('hex')}`);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(text.length - 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(text));
  return Buffer.concat([image.subarray(0, 33), length, text, crc, image.subarray(33)]);
};
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const MEDIA_FILE_FIELD = appUid('media.file');

export const listingMediaSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const APP = join(DEV, '../../packages/twenty-apps/alameen');
  const { graphql, runJob, removeEventsAbout, route } = workspaceApi({ SERVER, DEV });
  const run = Date.now();
  const probe = { property: `عقار فيفيا تجربة ${run}`, listing: `عرض فيفيا تجربة ${run}`, media: `ملف تجربة ${run}` };
  const listingFilter = `{ name: { in: ${JSON.stringify([probe.listing, probe.listing + ' RENT'])} } }`;
  const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();
  const token = () => execFileSync(join(DEV, 'workspace-key.sh'), [execFileSync(join(DEV, 'workspace-id.sh'), ['ours'], { encoding: 'utf8' }).trim()], { encoding: 'utf8' }).trim();

  // Uploads bytes the way Twenty's own upload does and returns the value for a Media's file field.
  const upload = async (bytes, label) => {
    const form = new FormData();
    form.append('operations', JSON.stringify({
      query: 'mutation($file: Upload!, $field: String!) { uploadFilesFieldFileByUniversalIdentifier(file: $file, fieldMetadataUniversalIdentifier: $field) { id } }',
      variables: { file: null, field: MEDIA_FILE_FIELD },
    }));
    form.append('map', JSON.stringify({ 0: ['variables.file'] }));
    form.append('0', new Blob([bytes], { type: label.endsWith('.mp4') ? 'video/mp4' : 'image/png' }), label);
    const res = await fetch(`${SERVER}/metadata`, { method: 'POST', headers: { authorization: `Bearer ${token()}`, 'x-apollo-operation-name': 'upload' }, body: form });
    const body = await res.json();
    if (body.errors?.length) throw new Error(`upload ${label}: ${body.errors.map((e) => e.message).join(' | ')}`);
    return [{ fileId: body.data.uploadFilesFieldFileByUniversalIdentifier.id, label }];
  };
  // Returns the new media's id, or the fields `select` names.
  const createMedia = async (fields, bytes = randomPng(), select) => {
    const file = await upload(bytes, `${fields.name ?? 'probe'}.${fields.kind === 'VIDEO' ? 'mp4' : 'png'}`);
    const { createMedia: row } = await graphql(OURS, `mutation($data: MediaCreateInput!) { createMedia(data: $data) { ${select ?? 'id'} } }`, {
      data: { name: probe.media, ...fields, file },
    });
    return select ? row : row.id;
  };
  // Polls `read` until `done` holds of its result (the functions run seconds after a write), else fails.
  const until = (what, read, done, seconds = 60) => untilServer(what, read, done, { seconds });
  const mediaRow = async (id) =>
    (await graphql(OURS, `{ medias(filter: { id: { eq: "${id}" }, and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }] }) {
      edges { node { id deletedAt checksum widthPx heightPx file { fileId url } thumbnail { fileId url } } } } }`)).medias.edges[0]?.node ?? null;
  // The files on disk named for any of these file ids (Twenty stores a FILES upload as <fileId>.<ext>), in
  // the server's local storage (STORAGE_LOCAL_PATH, default .local-storage in packages/twenty-server).
  const storedFiles = (fileIds) => {
    const serverDir = join(DEV, '../../packages/twenty-server');
    const setting = readFileSync(join(serverDir, '.env'), 'utf8').match(/^STORAGE_LOCAL_PATH=(.*)$/m)?.[1]?.trim();
    const root = resolve(serverDir, setting || '.local-storage');
    if (!existsSync(root)) throw new Error(`no local storage at ${root}`);
    const found = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(join(dir, entry.name));
        else if (fileIds.some((id) => entry.name.startsWith(id))) found.push(entry.name);
      }
    };
    walk(root);
    return found.sort();
  };
  const liveWithChecksum = async (hash) =>
    (await graphql(OURS, `{ medias(filter: { checksum: { eq: "${hash}" } }) { edges { node { id } } } }`)).medias.edges.map((e) => e.node.id);
  const readinessOf = async (id) =>
    (await graphql(OURS, `{ listing(filter: { id: { eq: "${id}" } }) { viviaReady viviaMissing } }`)).listing;
  const probeListingId = async () =>
    (await graphql(OURS, `{ listings(filter: ${listingFilter}) { edges { node { id } } } }`)).listings.edges[0]?.node.id;
  const openViviaTab = async (page, listingId) => {
    await page.goto(`${FRONT}/object/listing/${listingId}`);
    await page.reload();
    await page.getByRole('tab', { name: 'Vivia' }).or(page.getByText('Vivia', { exact: true })).filter({ visible: true }).first().click();
  };
  const visible = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };

  // Removes the probes: media destroyed (so their files go too), their tasks, any Match the match jobs made
  // of the probe listing, the listing and property soft-deleted, and their events in الأحداث. Also run after a
  // failed step (verify.mjs), so it reads every id it needs before deleting anything.
  const ids = async (plural, filter) =>
    (await graphql(OURS, `{ ${plural}(filter: ${filter}) { edges { node { id } } } }`))[plural].edges.map((e) => e.node.id);
  const removeProbes = async () => {
    const listings = await ids('listings', listingFilter);
    const properties = await ids('properties', `{ name: { eq: ${JSON.stringify(probe.property)} } }`);
    const matches = listings.length ? await ids('matches', `{ listingId: { in: ${JSON.stringify(listings)} } }`) : [];
    await graphql(OURS, `mutation { deleteTasks(filter: { title: { like: ${JSON.stringify(`%${probe.media}%`)} } }) { id } }`);
    await graphql(OURS, `mutation { destroyMedias(filter: { name: { eq: ${JSON.stringify(probe.media)} },
      and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }] }) { id } }`);
    if (listings.length) await graphql(OURS, `mutation { deleteListingQuestions(filter: { listingId: { in: ${JSON.stringify(listings)} } }) { id } }`);
    if (matches.length) await graphql(OURS, `mutation { deleteMatches(filter: { id: { in: ${JSON.stringify(matches)} } }) { id } }`);
    await graphql(OURS, `mutation { deleteListings(filter: ${listingFilter}) { id } }`);
    await graphql(OURS, `mutation { deleteProperties(filter: { name: { eq: ${JSON.stringify(probe.property)} } }) { id } }`);
    await removeEventsAbout([...listings, ...properties, ...matches]);
  };

  const steps = [
    {
      // The tab lists the sample's photos in shot order, never the paper scan, the post with its link and both
      // questions, one with no answer. A reload first, so every row comes from the server.
      name: 'listing-vivia-tab',
      async run({ page }) {
        await openViviaTab(page, SAMPLE_LISTING);
        for (const name of PHOTOS) await visible(page, name, `the photos table lists ${name}`);
        if (await page.getByText(PAPER, { exact: true }).count()) throw new Error('the فيفيا tab shows the internal paper scan');
        const order = await Promise.all(PHOTOS.map(async (name) => (await page.getByText(name, { exact: true }).first().boundingBox()).y));
        if (order.some((y, i) => i > 0 && y < order[i - 1])) throw new Error(`the photos are not in shot order: ${PHOTOS.join(', ')} at y ${order.join(', ')}`);
        await visible(page, POST, 'the posts table lists the sample post');
        await visible(page, 'example.com', 'the post shows its link');
        for (const question of QUESTIONS) await visible(page, question, `the questions table lists ${question}`);
        await visible(page, 'أيوه، عداد غاز متركب', 'the answered question shows its answer');
        await shot(page, 'listing-vivia-tab');
      },
    },
    {
      // The gallery widget renders in the page itself (like the decisions widget), so its tiles are found by
      // data-testid. PHOTOS is the seed's photos in gallery order.
      name: 'listing-gallery',
      async run({ page }) {
        // The first sample photo's own file and thumbnail, once media-file has made the thumbnail (so the tile
        // below shows the thumbnail and the comparison with the viewer is real).
        const pathOf = (url) => new URL(url, 'http://x').pathname;
        const firstPhoto = await until('the first sample photo to have a thumbnail', async () =>
          (await graphql(OURS, `{ medias(filter: { listingId: { eq: "${SAMPLE_LISTING}" }, name: { eq: ${JSON.stringify(PHOTOS[0])} } }) {
            edges { node { file { url } thumbnail { url } } } } }`)).medias.edges[0]?.node ?? null,
        (row) => row?.file?.[0]?.url && row?.thumbnail?.[0]?.url);
        await openViviaTab(page, SAMPLE_LISTING);
        const tiles = page.locator('[data-testid^="gallery-photo-"]');
        try { await tiles.first().waitFor({ state: 'visible', timeout: 30000 }); }
        catch { throw new Error('expected: the gallery shows the sample listing\'s photos'); }
        const loaded = (image) => image.evaluate((element) => element.complete && element.naturalWidth > 0);
        // Waits for each image to finish loading (or fail) before its naturalWidth is read.
        for (const image of await tiles.locator('img').all()) await image.evaluate((element) => element.decode().catch(() => {}));
        if (await tiles.count() !== PHOTOS.length) throw new Error(`expected ${PHOTOS.length} tiles, saw ${await tiles.count()}`);
        const alts = await tiles.locator('img').evaluateAll((images) => images.map((image) => image.alt));
        // Equal to the sample's names, so the internal paper scan is absent too.
        if (alts.join('|') !== PHOTOS.join('|')) throw new Error(`gallery order is ${alts.join(', ')}, expected ${PHOTOS.join(', ')}`);
        for (const [index, image] of (await tiles.locator('img').all()).entries()) {
          if (!await loaded(image)) throw new Error(`gallery tile ${index + 1} (${alts[index]}) did not load`);
          if (!(await image.getAttribute('src')).includes('/file/')) throw new Error(`gallery tile ${index + 1} is not a stored file`);
        }
        const [first, second] = [await tiles.nth(0).boundingBox(), await tiles.nth(1).boundingBox()];
        if (!(first.x < second.x)) throw new Error(`English gallery should start on the left (x ${first.x} vs ${second.x})`);
        await shot(page, 'listing-gallery-grid');

        const thumbnailSource = await tiles.nth(0).locator('img').getAttribute('src');
        if (pathOf(thumbnailSource) !== pathOf(firstPhoto.thumbnail[0].url)) throw new Error(`the first tile shows ${pathOf(thumbnailSource)}, not the thumbnail ${pathOf(firstPhoto.thumbnail[0].url)}`);
        await tiles.nth(0).click();
        const full = page.locator('[data-testid="gallery-full"]');
        const viewer = page.getByTestId('gallery-viewer');
        await viewer.waitFor({ state: 'visible', timeout: 15000 });
        await full.waitFor({ state: 'visible', timeout: 15000 });
        await full.evaluate((element) => element.decode().catch(() => {}));
        const width = await full.evaluate((element) => element.naturalWidth);
        if (width !== 16) throw new Error(`the full photo is ${width}px wide, expected the seed's 16`);
        const fullPath = pathOf(await full.getAttribute('src'));
        if (fullPath !== pathOf(firstPhoto.file[0].url)) throw new Error(`the viewer shows ${fullPath}, not the media's file ${pathOf(firstPhoto.file[0].url)}`);
        if (fullPath === pathOf(thumbnailSource)) throw new Error('the viewer shows the thumbnail, not the full photo');
        await shot(page, 'listing-gallery-viewer');
        await viewer.getByRole('button', { name: 'Next', exact: true }).click();
        try {
          await page.waitForFunction(([name]) => document.querySelector('[data-testid="gallery-full"]')?.alt === name, [PHOTOS[1]], { timeout: 15000 });
          await viewer.getByText(`2 / ${PHOTOS.length}`, { exact: true }).waitFor({ state: 'visible', timeout: 15000 });
        } catch { throw new Error(`التالية did not move the viewer to ${PHOTOS[1]} (2 / ${PHOTOS.length}); its image is "${await full.getAttribute('alt')}"`); }
        // The second is a 1600x1200 photo: the viewer loads it whole and shows it large, scaled to the widget.
        await full.evaluate((element) => element.decode().catch(() => {}));
        const [natural, shown] = [await full.evaluate((element) => element.naturalWidth), (await full.boundingBox()).width];
        if (natural !== 1600) throw new Error(`the full ${PHOTOS[1]} is ${natural}px wide, expected 1600`);
        if (shown < 400) throw new Error(`the viewer shows ${PHOTOS[1]} ${Math.round(shown)}px wide, expected it large (at least 400)`);
        await shot(page, 'listing-gallery-viewer-large');
        await viewer.getByRole('button', { name: 'Back to photos', exact: true }).click();
        await tiles.first().waitFor({ state: 'visible', timeout: 15000 });
        if (await tiles.count() !== PHOTOS.length) throw new Error(`رجوع للصور did not bring back the ${PHOTOS.length} photos`);
      },
    },
    {
      // The unit test of the boundary (every private sentinel kept out, every sayable one in), then the same
      // query Vivia will use, run against the sample listing: no private column comes back.
      name: 'vivia-context-boundary',
      async run() {
        const out = execFileSync('yarn', ['vitest', 'run', 'src/vivia'], {
          cwd: APP,
          encoding: 'utf8',
          env: { ...process.env, VIVIA_LIVE_LISTING: SAMPLE_LISTING, TWENTY_API_URL: SERVER, TWENTY_APP_ACCESS_TOKEN: token() },
        });
        const summary = out.split('\n').filter((l) => /Tests |✓|×|\{"media"/.test(l));
        console.log(summary.map((l) => `     ${l.trim()}`).join('\n'));
        if (!/Tests\s+\d+ passed/.test(out) || /failed|skipped/.test(summary.join('\n'))) throw new Error('the vivia boundary tests did not all pass');
      },
    },
    {
      // Repair the floor and rooms on a disposable listing with five qualifying photos. Making
      // its internal edited video public makes it ready; internal again, not; confirmed 31 days ago, it lacks
      // the confirmation. The media and confirmation changes rely on the triggers alone, and the page
      // shows the result after a reload. Then the nightly run over every listing, its numbers printed.
      name: 'listing-checklist',
      async run({ page }) {
        const { createProperty: property } = await graphql(OURS, `mutation { createProperty(data: { name: ${JSON.stringify(probe.property)},
          areaId: "a1a00000-0000-4000-8000-000001000001", sizeM2: 110, finishing: LUX, licenceStatus: LICENSED }) { id } }`);
        const { createListing: listing } = await graphql(OURS, `mutation { createListing(data: { name: ${JSON.stringify(probe.listing)},
          propertyId: "${property.id}", askingPrice: { amountMicros: 1500000000000, currencyCode: "EGP" }, lastConfirmedAt: "${daysAgo(1)}" }) { id } }`);
        // A media counts once the media-file function has hashed it, a few seconds after it is created.
        for (const shot of ['LIVING_ROOM', 'KITCHEN', 'BATH', 'VIEW', 'BUILDING']) {
          await createMedia({ listingId: listing.id, kind: 'PHOTO', stage: 'EDITED', shot, visibility: 'PUBLIC' });
        }
        const clip = () => execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i',
          `color=c=0x${randomBytes(3).toString('hex')}:size=160x90:rate=8:duration=1`, '-threads', '1', '-pix_fmt', 'yuv420p',
          '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1']);
        const raw = await createMedia({ listingId: listing.id, kind: 'VIDEO', stage: 'RAW', visibility: 'PUBLIC' }, clip());
        const video = await createMedia({ listingId: listing.id, kind: 'VIDEO', stage: 'EDITED', visibility: 'INTERNAL' }, clip());
        await until('the raw file fingerprint', () => mediaRow(raw), (row) => !!row?.checksum);
        const missing = (items) => (r) => JSON.stringify([...(r.viviaMissing ?? [])].sort()) === JSON.stringify([...items].sort());

        await until('three outstanding repairs', () => readinessOf(listing.id), missing(['FLOOR', 'ROOMS', 'EDITED_VIDEO']));
        await openViviaTab(page, listing.id);
        const panel = page.getByTestId(`listing-repair-${listing.id}`);
        await panel.getByText('13/16').waitFor({ state: 'visible' });
        const permission = async () => (await graphql(OURS, `{ listing(filter: { id: { eq: "${listing.id}" } }) {
          status propertyId limitedReplies viviaReady viviaProgress viviaMissing } }`)).listing;
        const button = (name) => panel.getByRole('button', { name, exact: true });
        const state = (text) => panel.getByText(text, { exact: true }).waitFor({ state: 'visible' });
        const repair = (body, account) => route('/listing-repair', { listingId: listing.id, ...body }, account);
        const request = async (action) => {
          const { checklist } = await repair({ action: 'read' });
          const { updatedAt, replyScope, status, limitedReplies: prior, propertyId } = checklist;
          assert.ok(replyScope && checklist.canManageReplies);
          return { action, updatedAt, replyScope, status, prior, propertyId };
        };
        const initial = await permission();
        const enableRequest = await request('enableReplies');
        assert.equal((await repair(enableRequest, 'outsider')).reason, 'access');
        // A second signed-in operator cannot replay the first operator's choice.
        assert.equal((await repair(enableRequest, 'dad')).reason, 'changed');
        assert.deepEqual(await permission(), initial);
        const toggle = async (enable) => {
          await button(enable ? 'Reply with confirmed facts' : 'Pause Vivia').click();
          await state(enable ? 'Replies with confirmed facts' : 'Vivia is paused');
          const row = await permission();
          if (!row.limitedReplies?.startsWith(enable ? 'on:' : 'off:') || row.viviaReady || row.viviaProgress !== 13 / 16 ||
              !missing(['FLOOR', 'ROOMS', 'EDITED_VIDEO'])(row)) throw new Error('permission changed checklist or failed to persist');
          await panel.getByRole('button', { name: /Preview without sending/ }).click();
          const answer = enable ? 'المساحة 110 متر مربع. الدور لسه مش متأكد عندي.' : 'No reply available.';
          await panel.getByText(answer).waitFor({ state: 'visible' });
          await shot(page, enable ? 'listing-limited-enabled' : 'listing-limited-revoked');
        };
        await toggle(true);
        const locality = execFileSync('yarn', ['vitest', 'run', 'src/vivia/__tests__/limited-replies.spec.ts', '-t', 'reads the granted listing locality'], {
          cwd: APP,
          encoding: 'utf8',
          env: { ...process.env, VIVIA_GRANTED_LISTING: listing.id, TWENTY_API_URL: SERVER, TWENTY_APP_ACCESS_TOKEN: token() },
        });
        if (!/Tests\s+1 passed/.test(locality)) throw new Error('the granted listing locality regression did not run');
        const action = (name) => panel.getByRole('button', { name, exact: true }).click();
        const questions = async () => (await graphql(OURS, `{ listingQuestions(filter: { listingId: { eq: "${listing.id}" } }) {
          edges { node { id question answer answerApproval reviewState } } } }`)).listingQuestions.edges.map(({ node }) => node);
        await action('Review questions');
        const askOffice = 'Ask the office to confirm the floor';
        const askFloor = async () => {
          await action('Ask Vivia');
          await panel.getByRole('status').filter({ hasText: 'Which floor is it on?' })
            .getByRole('button', { name: askOffice, exact: true }).waitFor();
        };
        await askFloor();
        await action('Decline');
        await panel.getByText('No new follow-up. No message sent.', { exact: true }).waitFor();
        if ((await questions()).some((q) => JSON.parse(q.reviewState).waiters.some((w) => w.owner))) throw new Error('decline assigned a follow-up');
        for (let i = 0; i < 2; i++) {
          await askFloor();
          await action(askOffice);
          await panel.getByRole('button', { name: askOffice, exact: true }).waitFor({ state: 'hidden' });
          await panel.getByText(/Open follow-up/).waitFor();
        }
        const pending = await questions();
        const waiters = JSON.parse(pending[0].reviewState).waiters;
        if (pending.length !== 1 || waiters.length !== 1 || !waiters[0].owner || waiters[0].resolvedAt) throw new Error('duplicate or unowned follow-up');
        if (!waiters[0].ownerName) throw new Error('missing follow-up assignee name');
        await panel.getByText(`Open follow-up · Which floor is it on? · Assigned to ${waiters[0].ownerName}`, { exact: true }).waitFor();
        await shot(page, 'listing-question-followup');
        await action('Can I pay in installments over 5 years?');
        await action('Ask Vivia');
        await action('Review evidence');
        await panel.getByLabel('Evidence reference').fill('مستند تجريبي غير حقيقي');
        await action('Approve for customers for 7 days · Installments over 5 years are available.');
        await panel.getByText(/Approved for customers/).waitFor();
        await action('Ask Vivia');
        await panel.getByRole('status').getByText('ينفع التقسيط على ٥ سنين.', { exact: true }).or(
          panel.getByRole('status').filter({ hasText: 'ينفع التقسيط على ٥ سنين.' })).first().waitFor();
        await shot(page, 'listing-public-answer');
        await action('Withdraw answer');
        await panel.getByText(/Withdrawn/).waitFor();
        await action('Ask Vivia');
        await panel.getByText(/لسه معنديش إجابة مؤكدة/).waitFor();
        if ((await questions()).some((q) => q.answerApproval) || (await permission()).viviaProgress !== 13 / 16) throw new Error('withdrawal or score failed');
        const confirm = (days) => graphql(OURS, `mutation { updateListing(id: "${listing.id}", data: { lastConfirmedAt: "${daysAgo(days)}" }) { id } }`);
        await confirm(31);
        await panel.getByRole('button', { name: /Preview without sending/ }).click();
        await panel.getByText('No reply available.').waitFor({ state: 'visible' });
        await shot(page, 'listing-limited-stale');
        await until('stale confirmation gap', () => readinessOf(listing.id), missing(['FLOOR', 'ROOMS', 'EDITED_VIDEO', 'CONFIRMED']));
        await confirm(1);
        await until('fresh confirmation', () => readinessOf(listing.id), missing(['FLOOR', 'ROOMS', 'EDITED_VIDEO']));
        await openViviaTab(page, listing.id);
        await toggle(false);
        const paused = await permission();
        assert.equal(paused.status, 'AVAILABLE');
        assert.equal((await repair(enableRequest)).reason, 'changed');
        assert.deepEqual(await permission(), paused);

        for (const [field, input, expected] of [['floor', '٠', '14/16'], ['rooms', '٣', '15/16']]) {
          await panel.getByTestId(`repair-${field}`).fill(input);
          await action('Save');
          await panel.getByText(expected).waitFor({ state: 'visible' });
        }
        const saved = await graphql(OURS, `{ property(filter: { id: { eq: "${property.id}" } }) { floor rooms } }`);
        if (saved.property.floor !== 0 || saved.property.rooms !== 3) throw new Error('repairs missing on linked property');
        await until('the probe to lack only the edited video', () => readinessOf(listing.id), missing(['EDITED_VIDEO']));
        await openViviaTab(page, listing.id);
        await visible(page, 'Edited video missing', 'the Vivia tab shows Edited video missing');
        await shot(page, 'listing-checklist-missing-video');

        await until('video fingerprint', () => mediaRow(video), (row) => !!row?.checksum);
        const mediaAction = (account, action) => route('/listing-repair', {
          listingId: listing.id, propertyId: property.id, field: 'EDITED_VIDEO', action,
        }, account);
        for (const account of ['dad', 'agent']) {
          const { options } = await mediaAction(account, 'options');
          if (options?.canUpload !== false || options.items.length !== 1 || options.items[0].id !== video || !options.items[0].usable) {
            throw new Error(`${account} must be able to review only the attached edited clip`);
          }
          if ((await mediaAction(account, 'prepareMedia')).reason !== 'access') throw new Error(`${account} could prepare an unauthorized upload`);
        }
        if ((await mediaAction('outsider', 'options')).reason !== 'access') throw new Error('outsider saw media options');
        if ((await mediaAction('verify', 'options')).options?.canUpload !== true) throw new Error('admin cannot upload');
        await panel.getByRole('button', { name: 'Review edited video', exact: true }).click();
        await panel.getByRole('button', { name: 'Make file public for Vivia' }).click();
        await until('the probe to be ready', () => readinessOf(listing.id), (r) => r.viviaReady === true && missing([])(r));
        await openViviaTab(page, listing.id);
        // The record's name and the الناقص card first: both come from the record the chip would come from, so
        // once they show, an absent chip is absent, not unrendered yet.
        await visible(page, probe.listing, 'the probe listing\'s name');
        await visible(page, 'Missing items', 'the Missing items card');
        if (await page.getByText('Edited video missing', { exact: true }).count()) throw new Error('the page still shows Edited video missing on a ready listing');
        await state('16/16');
        await state('Vivia is paused');
        assert.equal((await permission()).limitedReplies, paused.limitedReplies);
        await panel.getByRole('button', { name: /Preview without sending/ }).click();
        await panel.getByText('No reply available.').waitFor();
        await shot(page, 'listing-checklist-ready');
        await panel.getByTestId('repair-floor').fill('');
        await action('Clear value');
        await panel.getByText('15/16', { exact: true }).waitFor();
        await until('floor gap returns', () => readinessOf(listing.id), missing(['FLOOR']));
        await panel.getByTestId('repair-floor').fill('٠');
        await action('Save');
        await panel.getByText('16/16', { exact: true }).waitFor();

        await graphql(OURS, `mutation { updateMedia(id: "${video}", data: { visibility: INTERNAL }) { id } }`);
        await until('the internal video to stop counting', () => readinessOf(listing.id), (r) => r.viviaReady === false && missing(['EDITED_VIDEO'])(r));
        await graphql(OURS, `mutation { updateListing(id: "${listing.id}", data: { lastConfirmedAt: "${daysAgo(31)}" }) { id } }`);
        await until('the 31-day-old confirmation to count as missing', () => readinessOf(listing.id), missing(['EDITED_VIDEO', 'CONFIRMED']));

        await runJob('listing-readiness');
        const again = await runJob('listing-readiness');
        if (again.written !== 0) throw new Error(`a second nightly readiness run wrote ${again.written} listing(s); it must write nothing`);
        if (!missing(['EDITED_VIDEO', 'CONFIRMED'])(await readinessOf(listing.id))) throw new Error('the nightly run changed the probe the triggers had settled');

        await confirm(1);
        await until('fresh confirmation before withdrawal', () => readinessOf(listing.id), missing(['EDITED_VIDEO']));
        const { createListing: sibling } = await graphql(OURS, `mutation { createListing(data: {
          name: ${JSON.stringify(probe.listing + ' RENT')}, propertyId: "${property.id}", dealType: RENT,
          lastConfirmedAt: "${daysAgo(1)}" }) { id } }`);
        const preserved = async () => {
          const { rental, property: flat, medias } = await graphql(OURS, `{
            rental: listing(filter: { id: { eq: "${sibling.id}" } }) { id propertyId status limitedReplies }
            property(filter: { id: { eq: "${property.id}" } }) { id floor rooms sizeM2 }
            medias(filter: { listingId: { eq: "${listing.id}" } }, orderBy: [{ id: AscNullsFirst }]) {
              edges { node { id visibility stage file { fileId } } }
            }
          }`);
          // Twenty adds short-lived signed URLs even to fileId projections.
          // Compare persistent file identity and metadata without recording access URLs.
          const files = medias.edges.map(({ node }) => ({
            ...node, file: node.file.map(({ fileId, label, extension }) => ({ fileId, label, extension })),
          }));
          assert.ok(files.every(({ file }) => file.length && file.every(({ fileId }) => fileId)));
          return { rental, flat, files,
            history: (await questions()).sort((a, b) => a.id.localeCompare(b.id)) };
        };
        const original = await preserved();
        assert.equal(original.rental.status, 'AVAILABLE');
        assert.equal(original.flat.id, property.id);
        assert.equal(original.files.length, 7);
        assert.equal(original.files.find(file => file.id === video).visibility, 'INTERNAL');
        assert.ok(original.history.length);
        await openViviaTab(page, listing.id);
        await state('Vivia is paused');
        const beforeCancel = await permission();
        await action('Withdraw this offer');
        await button('Confirm withdrawal').waitFor();
        await panel.getByRole('status').filter({ hasText: probe.listing }).filter({ hasText: 'This stops marketing' }).waitFor();
        await shot(page, 'listing-withdraw-confirmation');
        await action('Cancel');
        await button('Confirm withdrawal').waitFor({ state: 'hidden' });
        assert.deepEqual(await permission(), beforeCancel);
        const withdraw = { ...await request('withdrawOffer'), confirmedName: probe.listing, stopMarketingAndReplies: true };
        assert.equal((await repair(withdraw, 'outsider')).reason, 'access');
        assert.equal((await repair({ ...withdraw, confirmedName: probe.listing + ' RENT' })).reason, 'changed');
        assert.deepEqual(await permission(), beforeCancel);
        await action('Withdraw this offer');
        await action('Confirm withdrawal');
        await state('Offer withdrawn');
        await openViviaTab(page, listing.id);
        await state('Offer withdrawn');
        const withdrawn = await permission();
        assert.equal(withdrawn.status, 'WITHDRAWN');
        assert.equal(withdrawn.propertyId, property.id);
        assert.match(withdrawn.limitedReplies, /^off:/);
        assert.deepEqual(await preserved(), original);
        await shot(page, 'listing-offer-withdrawn');
        await action('Restore with Vivia paused');
        await state('Vivia is paused');
        await openViviaTab(page, listing.id);
        await state('Vivia is paused');
        const recovered = await permission();
        assert.equal(recovered.status, 'UNCONFIRMED');
        assert.match(recovered.limitedReplies, /^off:/);
        assert.notEqual(recovered.limitedReplies, withdrawn.limitedReplies);
        assert.equal((await repair(withdraw)).reason, 'changed');
        assert.deepEqual(await preserved(), original);
        await shot(page, 'listing-offer-restored');
      },
    },
    {
      // The same photo uploaded twice keeps one file: the second Media is destroyed (its stored file answers 404
      // after), and one DUPLICATE_MEDIA task, with an id from the destroyed media, names the kept one. The same
      // bytes uploaded after the original was trashed bring the original back. Two uploads of new bytes at once
      // end as one. A rerun of the function on the kept media writes nothing.
      name: 'media-dedupe',
      async run() {
        const bytes = randomPng();
        const hash = sha256(bytes);
        const first = await createMedia({ kind: 'PHOTO' }, bytes);
        await until('the first upload to be hashed', () => mediaRow(first), (m) => m?.checksum === hash);

        // The url comes back with the create: the dedupe function can destroy the copy before a later read sees it.
        const { id: second, file: [{ url: secondUrl }] } = await createMedia({ kind: 'PHOTO' }, bytes, 'id file { url }');
        await until('the second upload to be destroyed', () => mediaRow(second), (m) => m === null);
        if (JSON.stringify(await liveWithChecksum(hash)) !== JSON.stringify([first])) throw new Error('the first upload is not the one media left with these bytes');
        await until('the destroyed duplicate\'s file to stop being served', async () => (await fetch(secondUrl)).status, (status) => status === 404);
        const taskId = appUid(`mediaDuplicate.${second}`);
        const { tasks } = await graphql(OURS, `{ tasks(filter: { id: { eq: "${taskId}" } }) { edges { node { title taskKind
          taskTargets { edges { node { targetMediaId } } } } } } }`);
        const task = tasks.edges[0]?.node;
        if (task?.taskKind !== 'DUPLICATE_MEDIA' || task.taskTargets.edges[0]?.node.targetMediaId !== first) {
          throw new Error(`expected one DUPLICATE_MEDIA task naming the kept media; found ${JSON.stringify(task)}`);
        }
        console.log(`     task: ${task.title}`);

        const rerun = await runJob('media-file', { recordId: first });
        if (rerun.outcome !== 'unchanged') throw new Error(`a rerun on the kept media did ${rerun.outcome}; it must write nothing`);

        await graphql(OURS, `mutation { deleteMedia(id: "${first}") { id } }`);
        const third = await createMedia({ kind: 'PHOTO' }, bytes);
        await until('the re-upload to be destroyed and the trashed original restored', async () => [await mediaRow(third), await mediaRow(first)],
          ([t, f]) => t === null && f?.deletedAt === null);

        const raceBytes = randomPng();
        await Promise.all([createMedia({ kind: 'PHOTO' }, raceBytes), createMedia({ kind: 'PHOTO' }, raceBytes)]);
        await until('two uploads at once to end as one media', async () =>
          (await graphql(OURS, `{ medias(filter: { name: { eq: ${JSON.stringify(probe.media)} }, checksum: { is: NULL } }) { edges { node { id } } } }`)).medias.edges.length === 0
            ? (await liveWithChecksum(sha256(raceBytes))).length
            : -1,
        (n) => n === 1);
      },
    },
    {
      // A new photo gets a WebP thumbnail (at most 480 px, under 40 KB) and its size in pixels.
      name: 'media-thumbnail',
      async run() {
        const id = await createMedia({ kind: 'PHOTO' });
        const media = await until('the photo\'s thumbnail', () => mediaRow(id), (m) => (m?.thumbnail?.length ?? 0) > 0);
        const webp = Buffer.from(await (await fetch(media.thumbnail[0].url)).arrayBuffer());
        if (webp.subarray(0, 4).toString() !== 'RIFF' || webp.subarray(8, 12).toString() !== 'WEBP') throw new Error('the thumbnail is not a WebP');
        if (webp.length >= 40 * 1024) throw new Error(`the thumbnail is ${webp.length} bytes`);
        if (media.widthPx !== 16 || media.heightPx !== 16) throw new Error(`size ${media.widthPx}x${media.heightPx}, expected 16x16`);
        console.log(`     thumbnail ${webp.length} bytes`);
      },
    },
    {
      // A photo whose file is replaced keeps exactly one stored file and one thumbnail (#95): the old file and
      // the old thumbnail are deleted from storage (their urls answer 404 and no file on disk carries their
      // ids), the new ones stay. media-file run again writes nothing and the count stays 2.
      name: 'media-replace',
      async run() {
        const id = await createMedia({ kind: 'PHOTO' });
        const before = await until('the photo\'s first thumbnail', () => mediaRow(id), (m) => (m?.thumbnail?.length ?? 0) > 0);
        const old = { file: before.file[0], thumbnail: before.thumbnail[0] };
        // The count below only proves deletion if the old file and thumbnail were on disk to begin with.
        if (storedFiles([old.file.fileId, old.thumbnail.fileId]).length !== 2) {
          throw new Error(`before the replace, storage holds ${JSON.stringify(storedFiles([old.file.fileId, old.thumbnail.fileId]))}`);
        }

        const bytes = randomPng();
        const file = await upload(bytes, `${probe.media}.png`);
        await graphql(OURS, 'mutation($id: UUID!, $data: MediaUpdateInput!) { updateMedia(id: $id, data: $data) { id } }', { id, data: { file } });
        const after = await until('the new file\'s checksum and thumbnail', () => mediaRow(id),
          (m) => m?.checksum === sha256(bytes) && (m.thumbnail?.length ?? 0) > 0 && m.thumbnail[0].fileId !== old.thumbnail.fileId);
        const ids = [old.file.fileId, old.thumbnail.fileId, after.file[0].fileId, after.thumbnail[0].fileId];

        await until('the old file and old thumbnail to leave storage', () => storedFiles(ids), (found) => found.length === 2);
        const kept = storedFiles(ids);
        if (!kept.some((n) => n.startsWith(after.file[0].fileId)) || !kept.some((n) => n.startsWith(after.thumbnail[0].fileId))) {
          throw new Error(`storage kept the wrong files: ${JSON.stringify(kept)}`);
        }
        for (const [what, url] of [['old file', old.file.url], ['old thumbnail', old.thumbnail.url]]) {
          if ((await fetch(url)).status !== 404) throw new Error(`the ${what} is still served`);
        }
        for (const [what, url] of [['new file', after.file[0].url], ['new thumbnail', after.thumbnail[0].url]]) {
          if ((await fetch(url)).status !== 200) throw new Error(`the ${what} is not served`);
        }

        const rerun = await runJob('media-file', { recordId: id });
        if (rerun.outcome !== 'unchanged') throw new Error(`a rerun after the replace did ${rerun.outcome}; it must write nothing`);
        await new Promise((r) => setTimeout(r, 3000));
        if (storedFiles(ids).length !== 2) throw new Error(`after a rerun storage holds ${JSON.stringify(storedFiles(ids))}`);
        console.log(`     stored after replace: ${kept.length} files (${kept.join(', ')})`);
      },
    },
    {
      name: 'cleanup-listing-media',
      async run() {
        await removeProbes();
        if (await probeListingId()) throw new Error('the probe listing is still live after cleanup');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'listing-media', order: 160, steps: listingMediaSteps };
