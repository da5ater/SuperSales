// Steps for the post helper (features/posts.md, #99): the brother drops edited files on a listing's upload
// field, each becomes a checked Media and the new ones become draft posts on اليوم, and Mohamed publishes one to
// the Facebook Page. Facebook is a stand-in server this script runs (the app reads its address from the app
// variable FB_GRAPH_URL), so a publish is checked by what reached it. Probes are named per run and removed by
// cleanup-posts, which also puts the three app variables back.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';

import { OURS, untilServer, workspaceApi } from './api.mjs';
import { png } from './listing-media.mjs';
import { decisionRow, expectDecision, expectNoDecision, openToday } from './today.mjs';

const AREA = 'a1a00000-0000-4000-8000-000001000001';
const VARIABLES = ['FB_PAGE_ID', 'FB_PAGE_TOKEN', 'FB_GRAPH_URL'];
const PAGE_ID = '4242';
const TOKEN = 'verify-page-token';
const NOT_CONNECTED = 'صفحة فيسبوك مش متوصلة: حط FB_PAGE_ID و FB_PAGE_TOKEN في إعدادات التطبيق';
const lookupType = (path) => ({ '.png': 'image/png', '.mp4': 'video/mp4' })[extname(path)] ?? 'application/octet-stream';
export const postKey = (postId) => `posts.post.ready.${postId}`;
// The market note's probe rows carry this in their name, so a cleanup finds them from any run.
const NOTE_PROBE = 'نوت تجربة';
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
// src/jobs/market-note.ts requests(): طلب واحد, طلبين, 3 طلبات (to 10), 11 طلب.
const requests = (count) => (count === 1 ? 'طلب واحد' : count === 2 ? 'طلبين' : `${count} ${count <= 10 ? 'طلبات' : 'طلب'}`);

// A stand-in Graph API on a free local port. It answers the calls src/posts/facebook.ts makes and keeps each
// request (path, headers, body bytes) so a step can check what was sent. `fail` makes every call an error.
const startFakeGraph = async () => {
  const calls = [];
  const state = { fail: false };
  let photo = 0;
  // Feed posts are numbered on their own: a text post has no photo, so a photo count would repeat an id.
  let feed = 0;
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, 'http://fake');
      calls.push({ method: req.method, path: url.pathname, query: url.searchParams, headers: req.headers, body });
      const send = (status, json) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(json));
      };
      if (state.fail) return send(400, { error: { message: 'Verify: the page token expired', code: 190 } });
      const path = url.pathname.replace(/^\/v\d+\.\d+/, '');
      if (path === `/${PAGE_ID}/photos`) return send(200, { id: `photo${++photo}` });
      if (path === `/${PAGE_ID}/feed`) return send(200, { id: `${PAGE_ID}_900${++feed}` });
      if (path === `/${PAGE_ID}/videos`) return send(200, { id: 'video77' });
      if (path === `/${PAGE_ID}/video_reels`) {
        const form = new URLSearchParams(body.toString());
        return send(200, form.get('upload_phase') === 'start' ? { video_id: 'reel55', upload_url: `http://127.0.0.1:${server.address().port}/upload/reel55` } : { success: true });
      }
      if (path === '/upload/reel55') return send(200, { success: true });
      if (req.method === 'GET') return send(200, { permalink_url: `https://www.facebook.com/verify/${path.slice(1)}` });
      return send(404, { error: { message: `fake graph: no ${path}` } });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, state, close: () => new Promise((resolve) => server.close(resolve)) };
};

export const postsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql, metadata, route, runJob, removeEventsAbout, queueKeys } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const run = Date.now();
  const probe = { property: `عقار بوست تجربة ${run}`, listing: `عرض بوست تجربة ${run}` };
  const made = { listing: null, property: null, posts: {}, saved: null, dir: null, graph: null, note: null };

  // Polls `read` until `done` holds of its result (the functions run seconds after a write), else fails.
  const until = (what, read, done, seconds = 90) => untilServer(what, read, done, { seconds });

  // The app's variables: read once (to put back at cleanup), then set.
  let appId = null;
  const variables = async () => {
    appId ??= (await metadata(OURS, '{ findManyApplications { id name } }')).findManyApplications.find((a) => a.name === 'عقارات الأمين').id;
    return Object.fromEntries(
      (await metadata(OURS, `{ findOneApplication(id: "${appId}") { applicationVariables { key value } } }`)).findOneApplication.applicationVariables.map((v) => [v.key, v.value]),
    );
  };
  const setVariables = async (values) => {
    made.saved ??= await variables();
    for (const [key, value] of Object.entries(values)) {
      await metadata(OURS, 'mutation($k: String!, $v: String!, $a: UUID!) { updateOneApplicationVariable(key: $k, value: $v, applicationId: $a) }', { k: key, v: value, a: appId });
    }
    // The worker, where the publish function runs, memoizes the workspace's variables for 10 s: a publish right
    // after a change would still read the old values. Mohamed sets the token once, so only these steps wait.
    await new Promise((resolve) => setTimeout(resolve, 11_000));
  };

  const mediaOf = async () =>
    (await gql(`{ medias(filter: { listingId: { eq: "${made.listing}" } }, orderBy: [{ createdAt: AscNullsFirst }]) { edges { node {
      id name kind stage visibility checksum specIssues widthPx heightPx durationSeconds postId } } } }`)).medias.edges.map((e) => e.node);
  const postsOf = async () =>
    (await gql(`{ posts(filter: { listingId: { eq: "${made.listing}" } }) { edges { node {
      id status postType caption ctaKeyword publishError externalPostId url { primaryLinkUrl } } } } }`)).posts.edges.map((e) => e.node);
  const postById = async (id) => (await postsOf()).find((p) => p.id === id);
  const stagedFiles = async () => (await gql(`{ listing(filter: { id: { eq: "${made.listing}" } }) { postUpload { fileId } } }`)).listing.postUpload ?? [];

  // Test files the way the brother exports them: three photos, a vertical 1080x1920 H.264/AAC reel of 4 s, and a
  // landscape 1280x720 clip at 15 fps that Facebook would not take as a reel.
  const makeFiles = () => {
    made.dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'b99-verify-'));
    const photos = [[200, 40, 40], [40, 200, 40], [40, 40, 200]].map((rgb, index) => {
      const path = join(made.dir, `صورة ${index + 1} ${run}.png`);
      writeFileSync(path, Buffer.concat([png(rgb), Buffer.from(`${run}-${index}`)]));
      return path;
    });
    const video = (name, size, rate) => {
      const path = join(made.dir, name);
      execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc=size=${size}:rate=${rate}:duration=4`, '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-metadata', `comment=${run}`, path]);
      return path;
    };
    return { photos, reel: video(`ريل ${run}.mp4`, '1080x1920', 30), wide: video(`عرضي ${run}.mp4`, '1280x720', 15) };
  };

  // The brother's path: the listing's البوست tab, the upload field, Twenty's own file picker.
  const openPostTab = async (page) => {
    await page.goto(`${FRONT}/object/listing/${made.listing}`);
    await page.reload();
    await page.getByRole('tab', { name: 'Post' }).or(page.getByText('Post', { exact: true })).filter({ visible: true }).first().click();
  };
  const dropFiles = async (page, paths) => {
    await openPostTab(page);
    // The tab's upload box (a one-field fields widget) shows the field's placeholder; empty, as after every run,
    // a click there opens the file picker itself. The box is the last of the placeholders on the page (the
    // record's own fields card on the side comes first).
    const value = page.getByText('Upload post files', { exact: true }).filter({ visible: true }).last();
    await value.waitFor({ state: 'visible', timeout: 15000 });
    const chooser = page.waitForEvent('filechooser', { timeout: 15000 });
    await value.click();
    // Twenty sends each picked file in its own multipart request; pressing Escape before they are out drops them.
    let uploaded = 0;
    const allUploaded = new Promise((resolve) => {
      const seen = (response) => {
        if (!/multipart\/form-data/.test(response.request().headers()['content-type'] ?? '')) return;
        if (++uploaded < paths.length) return;
        page.off('response', seen);
        resolve();
      };
      page.on('response', seen);
    });
    // The files go in as name and bytes, not paths: with a newer Chromium than the one Playwright pins (the cloud
    // sandbox's) a path with Arabic letters arrives as no file, and a picker given paths fires cancel, which
    // Twenty takes as the user closing it.
    await (await chooser).setFiles(paths.map((path) => ({ name: basename(path), mimeType: lookupType(path), buffer: readFileSync(path) })));
    await Promise.race([allUploaded, new Promise((_, reject) => setTimeout(() => reject(new Error(`${uploaded} of ${paths.length} picked files were uploaded within 60 s`)), 60_000))]);
    await page.keyboard.press('Escape');
  };

  const removeProbes = async () => {
    if (made.listing) {
      const ids = (await mediaOf()).map((m) => m.id);
      if (ids.length) await gql(`mutation { destroyMedias(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
      const posts = (await postsOf()).map((p) => p.id);
      if (posts.length) {
        await gql(`mutation { deleteDecisionMarks(filter: { name: { in: ${JSON.stringify(posts.map(postKey))} } }) { id } }`);
        await gql(`mutation { destroyPosts(filter: { id: { in: ${JSON.stringify(posts)} } }) { id } }`);
      }
      await gql(`mutation { deleteListings(filter: { id: { eq: "${made.listing}" } }) { id } }`);
    }
    if (made.property) await gql(`mutation { deleteProperties(filter: { id: { eq: "${made.property}" } }) { id } }`);
    // The market note's probes, by name from any run: the note post (its month is far ahead, so never a real
    // note's), its area, property, sightings, wish and wish area.
    const named = async (plural, filter = `{ name: { like: "%${NOTE_PROBE}%" } }`) =>
      (await gql(`{ ${plural}(filter: ${filter}) { edges { node { id } } } }`))[plural].edges.map((e) => e.node.id);
    const notePosts = [...new Set([...(made.note?.post ? [made.note.post] : []), ...(await named('posts', `{ caption: { like: "%${NOTE_PROBE}%" } }`))])];
    if (notePosts.length) {
      await gql(`mutation { deleteDecisionMarks(filter: { name: { in: ${JSON.stringify(notePosts.map(postKey))} } }) { id } }`);
      await gql(`mutation { destroyPosts(filter: { id: { in: ${JSON.stringify(notePosts)} } }) { id } }`);
    }
    const noteRows = {};
    for (const [plural, Plural] of [['sightings', 'Sightings'], ['wishAreas', 'WishAreas'], ['wishes', 'Wishes'], ['properties', 'Properties'], ['areas', 'Areas']]) {
      noteRows[plural] = await named(plural);
      if (noteRows[plural].length) await gql(`mutation { delete${Plural}(filter: { id: { in: ${JSON.stringify(noteRows[plural])} } }) { id } }`);
    }
    await removeEventsAbout([made.listing, made.property, ...notePosts, ...Object.values(noteRows).flat()]);
    if (made.saved) await setVariables(Object.fromEntries(VARIABLES.map((key) => [key, made.saved[key] ?? ''])));
    if (made.graph) await made.graph.close();
    if (made.dir) rmSync(made.dir, { recursive: true, force: true });
    Object.assign(made, { listing: null, property: null, saved: null, graph: null, dir: null, note: null });
  };

  const steps = [
    {
      // Five files dropped at once through the field become five Media (edited, internal, hashed) and three
      // drafts: one post of the three photos, a reel, and a plain video whose problems are written on it. The
      // field is empty again, and the caption carries the listing's facts and its keyword, never a private one.
      name: 'post-upload',
      async run({ page }) {
        made.property = (await gql(`mutation { createProperty(data: { name: ${JSON.stringify(probe.property)}, propertyType: APARTMENT, areaId: "${AREA}",
          sizeM2: 150, rooms: 3, floor: 2, finishing: SUPER_LUX, licenceStatus: LICENSED }) { id } }`)).createProperty.id;
        made.listing = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(probe.listing)}, propertyId: "${made.property}", dealType: SALE,
          askingPrice: { amountMicros: 1500000000000, currencyCode: "EGP" }, bottomPrice: { amountMicros: 999777000000, currencyCode: "EGP" },
          negotiable: true }) { id } }`)).createListing.id;
        const files = makeFiles();
        made.files = files;
        await dropFiles(page, [...files.photos, files.reel, files.wide]);

        const media = await until('five media and an empty upload field', async () => ({ media: await mediaOf(), staged: await stagedFiles() }),
          (s) => s.media.length === 5 && s.staged.length === 0 && s.media.every((m) => m.postId));
        for (const m of media.media) {
          if (m.stage !== 'EDITED' || m.visibility !== 'INTERNAL' || !m.checksum) throw new Error(`a dropped file became ${JSON.stringify(m)}`);
        }
        const reel = media.media.find((m) => m.name === `ريل ${run}`);
        const wide = media.media.find((m) => m.name === `عرضي ${run}`);
        if (!reel || reel.specIssues /* Twenty keeps an empty TEXT as '' */ || reel.widthPx !== 1080 || reel.heightPx !== 1920 || reel.durationSeconds !== 4) throw new Error(`the reel reads ${JSON.stringify(reel)}`);
        if (!wide?.specIssues?.includes('مش طولي 9:16') || !wide.specIssues.includes('الفريمات 15')) throw new Error(`the landscape clip's problems read ${JSON.stringify(wide?.specIssues)}`);

        const posts = await postsOf();
        const shape = posts.map((p) => p.postType).sort();
        if (JSON.stringify(shape) !== JSON.stringify(['CAROUSEL', 'REEL', 'VIDEO']) || posts.some((p) => p.status !== 'DRAFT')) throw new Error(`the drafts read ${JSON.stringify(posts)}`);
        made.posts = Object.fromEntries(posts.map((p) => [p.postType, p.id]));
        const carousel = posts.find((p) => p.postType === 'CAROUSEL');
        if (media.media.filter((m) => m.postId === carousel.id).length !== 3) throw new Error('the photo post does not hold the three photos');
        for (const want of ['شقة للبيع', '150 متر', '3 أوض', 'سوبر لوكس', '1,500,000', carousel.ctaKeyword]) {
          if (!carousel.caption.includes(want)) throw new Error(`the caption lacks ${want}: ${carousel.caption}`);
        }
        if (/999,?777/.test(posts.map((p) => p.caption).join('\n'))) throw new Error('a caption carries the private bottom price');
        console.log(`     caption: ${carousel.caption.split('\n')[0]} … ${carousel.ctaKeyword}`);

        // The brother sees the problem on the tab after a reload.
        await openPostTab(page);
        await page.getByText(/مش طولي 9:16/).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 15000 });
        await shot(page, 'post-upload');

        // The same photo dropped again is not a second media.
        await dropFiles(page, [files.photos[0]]);
        await until('the repeated photo to leave the field', stagedFiles, (staged) => staged.length === 0);
        await new Promise((r) => setTimeout(r, 3000));
        if ((await mediaOf()).length !== 5) throw new Error('a photo dropped twice made a second media');
      },
    },
    {
      // The three drafts are on اليوم with the publish button and the caption to copy; the plain video's row
      // says what is wrong with it. The copy button puts the post's caption on the clipboard.
      name: 'post-ready-on-today',
      async run({ page }) {
        await openToday(page);
        for (const id of Object.values(made.posts)) {
          await expectDecision(page, postKey(id), `the draft ${id} in القرارات`);
          const row = decisionRow(page, postKey(id));
          if (!(await row.getByText('Post ready', { exact: true }).count())) throw new Error(`${id} has no Post ready chip`);
          await row.getByRole('button', { name: 'Publish to page', exact: true }).waitFor({ state: 'visible' });
        }
        if (!(await decisionRow(page, postKey(made.posts.VIDEO)).getByText(/outside the 9:16 aspect ratio/).count())) throw new Error('the plain video row does not show its problem');
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(FRONT).origin });
        await page.locator(`[data-testid="decision-copy-${postKey(made.posts.CAROUSEL)}"]`).click();
        await page.getByText('Text copied').first().waitFor({ state: 'visible', timeout: 10000 });
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        if (copied !== (await postById(made.posts.CAROUSEL)).caption) throw new Error(`the clipboard holds ${JSON.stringify(copied)}, not the caption`);
        await shot(page, 'post-ready-on-today');
      },
    },
    {
      // With no page connected, publish answers why and the post stays a draft.
      name: 'post-publish-not-connected',
      async run() {
        await setVariables({ FB_PAGE_ID: '', FB_PAGE_TOKEN: '', FB_GRAPH_URL: '' });
        const item = (await route('/decisions', { limit: 100_000 })).items.find((i) => i.key === postKey(made.posts.REEL));
        const answer = await route('/decisions/act', { key: item.key, action: 'approve', version: item.version });
        if (answer.ok !== false || answer.reason !== NOT_CONNECTED) throw new Error(`publishing with no page answered ${JSON.stringify(answer)}`);
        if ((await postById(made.posts.REEL)).status !== 'DRAFT') throw new Error('the post left DRAFT with no page connected');
      },
    },
    {
      // Mohamed edits the caption, then publishes the photo post and the reel from اليوم. The stand-in Facebook gets
      // the three photos unpublished and one feed post with the edited caption, and the reel in three steps with
      // its bytes; each post records its link and id, its files are published and public, and the row is gone.
      name: 'post-publish',
      async run({ page }) {
        made.graph = await startFakeGraph();
        await setVariables({ FB_PAGE_ID: PAGE_ID, FB_PAGE_TOKEN: TOKEN, FB_GRAPH_URL: made.graph.url });
        const edited = `${(await postById(made.posts.CAROUSEL)).caption}\nتعديل محمد ${run}`;
        await gql('mutation($id: UUID!, $c: String!) { updatePost(id: $id, data: { caption: $c }) { id } }', { id: made.posts.CAROUSEL, c: edited });

        await openToday(page);
        for (const type of ['CAROUSEL', 'REEL']) {
          const key = postKey(made.posts[type]);
          await expectDecision(page, key, `the ${type} draft in القرارات`);
          await decisionRow(page, key).getByRole('button', { name: 'Publish to page', exact: true }).click();
          await decisionRow(page, key).waitFor({ state: 'detached', timeout: 15000 });
        }
        const published = await until('both posts to be published', async () => [await postById(made.posts.CAROUSEL), await postById(made.posts.REEL)],
          (posts) => posts.every((p) => p.status === 'PUBLISHED'));
        for (const post of published) {
          if (!post.url?.primaryLinkUrl?.startsWith('https://www.facebook.com/verify/') || !post.externalPostId || post.publishError) throw new Error(`a published post reads ${JSON.stringify(post)}`);
        }

        const calls = made.graph.calls;
        const photos = calls.filter((c) => c.path.endsWith(`/${PAGE_ID}/photos`));
        if (photos.length !== 3) throw new Error(`the page got ${photos.length} photo uploads, expected 3`);
        for (const [index, path] of made.files.photos.entries()) {
          if (!photos.some((c) => c.body.includes(readFileSync(path)))) throw new Error(`photo ${index + 1}'s bytes never reached the page`);
        }
        const feed = new URLSearchParams(calls.find((c) => c.path.endsWith(`/${PAGE_ID}/feed`)).body.toString());
        if (feed.get('message') !== edited || feed.get('access_token') !== TOKEN || !feed.get('attached_media[2]')) throw new Error(`the feed post read ${feed}`);
        const upload = calls.find((c) => c.path === '/upload/reel55');
        const reelBytes = readFileSync(made.files.reel);
        if (!upload || !upload.body.equals(reelBytes) || upload.headers.file_size !== String(reelBytes.length)) throw new Error('the reel bytes did not reach the upload host whole');
        const finish = calls.map((c) => new URLSearchParams(c.body.toString())).find((form) => form.get('upload_phase') === 'finish');
        if (finish?.get('video_state') !== 'PUBLISHED' || !finish.get('description')) throw new Error('the reel was never finished with its caption');

        const media = await mediaOf();
        const sent = media.filter((m) => m.postId === made.posts.CAROUSEL || m.postId === made.posts.REEL);
        if (sent.length !== 4 || sent.some((m) => m.stage !== 'PUBLISHED' || m.visibility !== 'PUBLIC')) throw new Error(`the published files read ${JSON.stringify(sent)}`);
        const other = media.find((m) => m.postId === made.posts.VIDEO);
        if (other.stage !== 'EDITED') throw new Error('a file of the unpublished post was flipped');

        await openToday(page);
        for (const type of ['CAROUSEL', 'REEL']) await expectNoDecision(page, postKey(made.posts[type]), 'a published post', queueKeys);
        await openPostTab(page);
        // Twenty shows a link without its scheme and host.
        await page.getByText(/verify\/4242_/).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 15000 });
        await shot(page, 'post-publish');
      },
    },
    {
      // Facebook refusing a publish puts the post back to a draft with its reason, the row returns to اليوم
      // with it, and no file is flipped.
      name: 'post-publish-failure',
      async run({ page }) {
        made.graph.state.fail = true;
        const key = postKey(made.posts.VIDEO);
        await openToday(page);
        await expectDecision(page, key, 'the plain video draft in القرارات');
        await decisionRow(page, key).getByRole('button', { name: 'Publish to page', exact: true }).click();
        const post = await until('the refused post to be a draft again', () => postById(made.posts.VIDEO), (p) => p.status === 'DRAFT' && p.publishError);
        if (post.publishError !== 'فيسبوك: Verify: the page token expired') throw new Error(`the reason reads ${post.publishError}`);
        if ((await mediaOf()).find((m) => m.postId === made.posts.VIDEO).stage !== 'EDITED') throw new Error('a refused post flipped its file');
        await openToday(page);
        await expectDecision(page, key, 'the refused post back in القرارات');
        if (!(await decisionRow(page, key).getByText(/page token expired/).count())) throw new Error('the row does not say why the publish failed');
        await shot(page, 'post-publish-failure');
        made.graph.state.fail = false;
      },
    },
    {
      // The monthly market note (#111): with a probe area (four sale prices, one far off) and an open wish in it,
      // market-note run for a month far ahead drafts one text post: its title, how many wishes are open, and the
      // area's price range per m², the middle half (19.5k to 39k, middle 21k). A second run drafts nothing new.
      // On اليوم it is a ready post that says كلام بس; publishing sends the stand-in Page one feed post with the
      // text and no photo.
      name: 'post-market-note',
      async run({ page }) {
        // A month no real note has: the job's clock is moved there, and the sightings are dated in it.
        const now = new Date(Date.UTC(2090 + (run % 40), run % 12, 15, 10));
        const title = `نوت السوق · ${MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
        const seenAt = new Date(now.getTime() - 86_400_000).toISOString();
        const name = (what) => `${what} ${NOTE_PROBE} ${run}`;
        const area = (await gql(`mutation { createArea(data: { name: ${JSON.stringify(name('منطقة'))} }) { id } }`)).createArea.id;
        const property = (await gql(`mutation { createProperty(data: { name: ${JSON.stringify(name('عقار'))}, propertyType: APARTMENT, areaId: "${area}", sizeM2: 100 }) { id } }`)).createProperty.id;
        await gql(`mutation { createSightings(data: [${[1_800_000, 2_000_000, 2_200_000, 9_000_000].map((price, index) => `{ name: ${JSON.stringify(name(`سعر ${index + 1}`))},
          propertyId: "${property}", source: FACEBOOK_GROUP, dealType: SALE, priceUnit: TOTAL, price: { amountMicros: ${price * 1e6}, currencyCode: "EGP" },
          seenAt: "${seenAt}" }`).join(', ')}]) { id } }`);
        const wish = (await gql(`mutation { createWish(data: { name: ${JSON.stringify(name('طلب'))}, dealType: SALE, status: ACTIVE, propertyTypes: [FACTORY] }) { id } }`)).createWish.id;
        await gql(`mutation { createWishArea(data: { name: ${JSON.stringify(name('منطقة الطلب'))}, wishId: "${wish}", areaId: "${area}" }) { id } }`);

        const first = await runJob('market-note', { now: now.toISOString() });
        made.note = { post: first.postId };
        if (first.outcome !== 'drafted') throw new Error(`market-note's first run says ${JSON.stringify(first)}`);
        const { wishes } = await gql('{ wishes(filter: { status: { eq: ACTIVE } }) { totalCount } }');
        const { post } = await gql(`{ post(filter: { id: { eq: "${first.postId}" } }) { name status postType channel caption listingId } }`);
        const priceLine = `• ${name('منطقة')}: من 19.5 ألف لـ 39 ألف (في النص 21 ألف)`;
        const want = [`📊 ${title}`, `عندنا دلوقتي ${requests(wishes.totalCount)} شغالة`, priceLine, '🏠 أكتر حاجة مطلوبة:', 'مصنع'];
        if (post?.name !== title || post.status !== 'DRAFT' || post.postType !== 'TEXT' || post.channel !== 'FB_PAGE' || post.listingId) {
          throw new Error(`the note post reads ${JSON.stringify({ ...post, caption: undefined })}; expected a DRAFT TEXT post on FB_PAGE named ${title}`);
        }
        const missing = want.filter((line) => !post.caption?.includes(line));
        if (missing.length) throw new Error(`the note's text lacks ${JSON.stringify(missing)}; it reads ${JSON.stringify(post.caption)}`);

        const second = await runJob('market-note', { now: now.toISOString() });
        if (second.outcome !== 'already drafted' || second.postId !== first.postId) throw new Error(`a second run says ${JSON.stringify(second)}`);
        const { posts } = await gql(`{ posts(filter: { name: { eq: ${JSON.stringify(title)} } }) { totalCount } }`);
        if (posts.totalCount !== 1) throw new Error(`${posts.totalCount} posts are named ${title} after two runs`);

        made.graph ??= await startFakeGraph();
        made.graph.state.fail = false;
        if ((await variables()).FB_GRAPH_URL !== made.graph.url) await setVariables({ FB_PAGE_ID: PAGE_ID, FB_PAGE_TOKEN: TOKEN, FB_GRAPH_URL: made.graph.url });
        const key = postKey(first.postId);
        await openToday(page);
        await expectDecision(page, key, 'the market note in القرارات');
        const row = decisionRow(page, key);
        const text = await row.innerText();
        if (!text.includes(title) || !text.includes('Text only') || text.includes('No files')) throw new Error(`the note's row reads ${JSON.stringify(text)}`);
        await shot(page, 'post-market-note');
        const before = made.graph.calls.length;
        await row.getByRole('button', { name: 'Publish to page', exact: true }).click();
        await row.waitFor({ state: 'detached', timeout: 15000 });
        const published = await until('the note to be published', async () =>
          (await gql(`{ post(filter: { id: { eq: "${first.postId}" } }) { status externalPostId publishError } }`)).post, (p) => p.status === 'PUBLISHED' || p.publishError);
        if (published.status !== 'PUBLISHED' || !published.externalPostId) throw new Error(`the published note reads ${JSON.stringify(published)}`);
        const calls = made.graph.calls.slice(before);
        if (calls.some((c) => c.path.endsWith(`/${PAGE_ID}/photos`))) throw new Error('publishing the note uploaded a photo');
        const feed = calls.find((c) => c.path.endsWith(`/${PAGE_ID}/feed`));
        const form = feed && new URLSearchParams(feed.body.toString());
        if (!form || form.get('message') !== post.caption || [...form.keys()].some((k) => k.startsWith('attached_media'))) {
          throw new Error(`the Page got ${form ? `a feed post of ${form}` : 'no feed post'}; expected the note's text alone`);
        }
      },
    },
    {
      name: 'cleanup-posts',
      async run() {
        const listing = made.listing;
        await removeProbes();
        if (!listing) return;
        const left = (await gql(`{ listings(filter: { id: { eq: "${listing}" } }) { edges { node { id } } } }`)).listings.edges;
        if (left.length) throw new Error('the probe listing is still live after cleanup');
      },
    },
  ];
  // The steps make their test videos with ffmpeg. Without it they skip and say so, instead of failing for a tool
  // the machine lacks; cleanup still runs.
  let missing;
  const ffmpegMissing = () => {
    if (missing === undefined) {
      try {
        execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
        missing = null;
      } catch {
        missing = 'ffmpeg is not on the PATH';
      }
    }
    return missing;
  };
  for (const step of steps.filter((s) => s.name !== 'cleanup-posts')) {
    const run = step.run;
    step.run = async (context) => {
      const why = ffmpegMissing();
      if (why) return console.log(`     SKIPPED ${step.name}: ${why}`);
      return run(context);
    };
  }
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'posts', order: 170, steps: postsSteps };
