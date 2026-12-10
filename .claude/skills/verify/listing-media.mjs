// Steps for what Vivia answers from (features/listing-media.md): the sample flat listing's فيفيا tab, the
// privacy boundary run against the stack, and the readiness checklist on a probe listing. The sample
// (alameen/dev/seed.mjs) is only read; probes are named per run and removed by cleanup-listing-media.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

import { OURS, workspaceApi } from './api.mjs';

// The seed's fixed ids: the flat listing and its media, post and questions.
const sample = (object, row) => `a1a00000-0000-4000-8000-${String(object).padStart(6, '0')}${String(row).padStart(6, '0')}`;
export const SAMPLE_LISTING = sample(3, 1);
const PHOTOS = ['ريسبشن (عينة)', 'أوضة نوم (عينة)', 'مطبخ (عينة)', 'حمام (عينة)', 'فيو (عينة)', 'العمارة من برة (عينة)'];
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
const randomPng = () => png([...randomBytes(3)]);
const uuidV5 = (name, namespace) => {
  const h = createHash('sha1').update(Buffer.from(namespace.replace(/-/g, ''), 'hex')).update(name).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
};
// uid('media.file') in the app's src/ids.ts.
const MEDIA_FILE_FIELD = uuidV5('media.file', '723f1765-8d4f-4f03-b568-12cbc34d2d2c');

export const listingMediaSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const APP = join(DEV, '../../packages/twenty-apps/alameen');
  const { graphql, runJob } = workspaceApi({ SERVER, DEV });
  const run = Date.now();
  const probe = { property: `عقار فيفيا تجربة ${run}`, listing: `عرض فيفيا تجربة ${run}`, media: `ملف تجربة ${run}` };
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
    form.append('0', new Blob([bytes], { type: 'image/png' }), label);
    const res = await fetch(`${SERVER}/metadata`, { method: 'POST', headers: { authorization: `Bearer ${token()}`, 'x-apollo-operation-name': 'upload' }, body: form });
    const body = await res.json();
    if (body.errors?.length) throw new Error(`upload ${label}: ${body.errors.map((e) => e.message).join(' | ')}`);
    return [{ fileId: body.data.uploadFilesFieldFileByUniversalIdentifier.id, label }];
  };
  const createMedia = async (fields, bytes = randomPng()) => {
    const file = await upload(bytes, `${fields.name ?? 'probe'}.png`);
    const { createMedia: row } = await graphql(OURS, 'mutation($data: MediaCreateInput!) { createMedia(data: $data) { id } }', {
      data: { name: probe.media, ...fields, file },
    });
    return row.id;
  };
  // Polls `read` until `done` holds of its result (the functions run seconds after a write), else fails.
  const until = async (what, read, done, seconds = 60) => {
    let last;
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 1000))) {
      last = await read();
      if (done(last)) return last;
    }
    throw new Error(`waited ${seconds}s for ${what}; last saw ${JSON.stringify(last)}`);
  };
  const readinessOf = async (id) =>
    (await graphql(OURS, `{ listing(filter: { id: { eq: "${id}" } }) { viviaReady viviaMissing } }`)).listing;
  const probeListingId = async () =>
    (await graphql(OURS, `{ listings(filter: { name: { eq: ${JSON.stringify(probe.listing)} } }) { edges { node { id } } } }`)).listings.edges[0]?.node.id;
  const openViviaTab = async (page, listingId) => {
    await page.goto(`${FRONT}/object/listing/${listingId}`);
    await page.reload();
    await page.getByRole('tab', { name: 'فيفيا' }).or(page.getByText('فيفيا', { exact: true })).filter({ visible: true }).first().click();
  };
  const visible = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };

  return [
    {
      // The tab lists the six photos in shot order, never the paper scan, the post with its link and both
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
      // A probe listing with every fact and five public photos, one per shot, lacks only an edited video. Making
      // its internal edited video public makes it ready; internal again, not; confirmed 31 days ago, it lacks
      // the confirmation. Each change reaches viviaReady through the readiness triggers alone, and the page
      // shows the result after a reload. Then the nightly run over every listing, its numbers printed.
      name: 'listing-checklist',
      async run({ page }) {
        const { createProperty: property } = await graphql(OURS, `mutation { createProperty(data: { name: ${JSON.stringify(probe.property)},
          areaId: "a1a00000-0000-4000-8000-000001000001", sizeM2: 110, rooms: 3, floor: 0, finishing: LUX, licenceStatus: LICENSED }) { id } }`);
        const { createListing: listing } = await graphql(OURS, `mutation { createListing(data: { name: ${JSON.stringify(probe.listing)},
          propertyId: "${property.id}", askingPrice: { amountMicros: 1500000000000, currencyCode: "EGP" }, lastConfirmedAt: "${daysAgo(1)}" }) { id } }`);
        // A media counts once it is hashed; until the media-file function does that, the probe sets a checksum.
        const hashed = () => ({ checksum: randomBytes(32).toString('hex') });
        for (const shot of ['LIVING_ROOM', 'KITCHEN', 'BATH', 'VIEW', 'BUILDING']) {
          await createMedia({ listingId: listing.id, kind: 'PHOTO', stage: 'EDITED', shot, visibility: 'PUBLIC', ...hashed() });
        }
        const video = await createMedia({ listingId: listing.id, kind: 'VIDEO', stage: 'EDITED', visibility: 'INTERNAL', ...hashed() });
        const missing = (items) => (r) => JSON.stringify([...(r.viviaMissing ?? [])].sort()) === JSON.stringify([...items].sort());

        await until('the probe to lack only the edited video', () => readinessOf(listing.id), missing(['EDITED_VIDEO']));
        await openViviaTab(page, listing.id);
        await visible(page, 'ناقص فيديو متعدل', 'the فيفيا tab shows ناقص فيديو متعدل');
        await shot(page, 'listing-checklist-missing-video');

        await graphql(OURS, `mutation { updateMedia(id: "${video}", data: { visibility: PUBLIC }) { id } }`);
        await until('the probe to be ready', () => readinessOf(listing.id), (r) => r.viviaReady === true && missing([])(r));
        await openViviaTab(page, listing.id);
        await page.getByText('الصور', { exact: true }).first().waitFor();
        if (await page.getByText('ناقص فيديو متعدل', { exact: true }).count()) throw new Error('the page still shows ناقص فيديو متعدل on a ready listing');
        await shot(page, 'listing-checklist-ready');

        await graphql(OURS, `mutation { updateMedia(id: "${video}", data: { visibility: INTERNAL }) { id } }`);
        await until('the internal video to stop counting', () => readinessOf(listing.id), (r) => r.viviaReady === false && missing(['EDITED_VIDEO'])(r));
        await graphql(OURS, `mutation { updateListing(id: "${listing.id}", data: { lastConfirmedAt: "${daysAgo(31)}" }) { id } }`);
        await until('the 31-day-old confirmation to count as missing', () => readinessOf(listing.id), missing(['EDITED_VIDEO', 'CONFIRMED']));

        await runJob('listing-readiness');
        const again = await runJob('listing-readiness');
        if (again.written !== 0) throw new Error(`a second nightly readiness run wrote ${again.written} listing(s); it must write nothing`);
        if (!missing(['EDITED_VIDEO', 'CONFIRMED'])(await readinessOf(listing.id))) throw new Error('the nightly run changed the probe the triggers had settled');
      },
    },
    {
      // Removes the probes: media destroyed (so their files go too), the listing and property soft-deleted.
      name: 'cleanup-listing-media',
      async run() {
        await graphql(OURS, `mutation { destroyMedias(filter: { name: { eq: ${JSON.stringify(probe.media)} },
          and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }] }) { id } }`);
        await graphql(OURS, `mutation { deleteListings(filter: { name: { eq: ${JSON.stringify(probe.listing)} } }) { id } }`);
        await graphql(OURS, `mutation { deleteProperties(filter: { name: { eq: ${JSON.stringify(probe.property)} } }) { id } }`);
        if (await probeListingId()) throw new Error('the probe listing is still live after cleanup');
      },
    },
  ];
};
