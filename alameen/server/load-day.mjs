#!/usr/bin/env node
// One working day of the office, played against a stack in a few minutes, to measure what the server box needs.
// Three users at once, each doing its own share of a busy day (B98's assumption, stated, not measured):
//   Dad (street)    25 properties, each with a sighting and its owner, then 25 list views
//   brother (media) 15 listings, 45 listing edits, 30 photos uploaded (1600x1200 PNG; the worker makes thumbnails)
//   Mohamed         60 calls logged on people, 25 follow-up edits, 150 list views and record opens
// That is 290 writes and ~400 reads, about what three people do in 8 hours, in --minutes (default 10).
// Every name carries "(حمل)" so the rows are easy to find and trash. Runs through the API key of our workspace.
// Usage: ALAMEEN_BACKEND=native ALAMEEN_ENV_FILE=<env> [ALAMEEN_ACCOUNTS=<file>] load-day.mjs [--minutes N]
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const DEV = join(dirname(fileURLToPath(import.meta.url)), '..', 'dev');
const env = Object.fromEntries(readFileSync(process.env.ALAMEEN_ENV_FILE, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s)));
const SERVER = `http://127.0.0.1:${env.SERVER_PORT}`;
const minutesArg = process.argv.indexOf('--minutes');
const MINUTES = minutesArg > 0 ? Number(process.argv[minutesArg + 1]) : 10;
const sh = (script) => execFileSync('bash', ['-c', `. "${DEV}/lib.sh"; load_env; ${script}`], { encoding: 'utf8' }).trim();
const workspace = sh('dev_workspace_id ours');
const key = sh(`"${DEV}/workspace-key.sh" ${workspace}`);
// The Media.file field's id, derived the way seed.mjs derives it (uuid v5 of "media.file" in the app's namespace).
const MEDIA_FILE_FIELD = (() => {
  const namespace = readFileSync(join(DEV, 'seed.mjs'), 'utf8').match(/uuidV5\('media\.file', '([0-9a-f-]{36})'\)/)[1];
  const h = createHash('sha1').update(Buffer.from(namespace.replace(/-/g, ''), 'hex')).update('media.file').digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
})();

const timings = [];
const gql = async (endpoint, query, variables, op) => {
  const t0 = performance.now();
  const res = await fetch(`${SERVER}/${endpoint}`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  timings.push({ op, ms: performance.now() - t0 });
  if (body.errors?.length) throw new Error(`${op}: ${body.errors.map((e) => e.message).join(' | ')}`);
  return body.data;
};
const create = async (singular, data) => (await gql('graphql', `mutation($d: ${singular}CreateInput!) { create${singular}(data: $d) { id } }`, { d: data }, `create ${singular}`))[`create${singular}`].id;
const update = (singular, id, data) => gql('graphql', `mutation($i: UUID!, $d: ${singular}UpdateInput!) { update${singular}(id: $i, data: $d) { id } }`, { i: id, d: data }, `update ${singular}`);
const list = (plural) => gql('graphql', `{ ${plural}(first: 60, orderBy: [{ createdAt: DescNullsLast }]) { totalCount edges { node { id name ${plural === 'people' ? '{ firstName }' : ''} createdAt } } } }`, {}, `list ${plural}`);
const open = (singular, id) => gql('graphql', `query($i: UUID!) { ${singular}(filter: { id: { eq: $i } }) { id createdAt updatedAt } }`, { i: id }, `open ${singular}`);

// A 1600x1200 RGB photo with noise rows, so it does not compress to nothing (~1-2 MB, like a phone photo resized).
const photo = () => {
  const w = 1600, h = 1200;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { const row = y * (w * 3 + 1); raw[row] = 0; if (y % 4 === 0) randomBytes(w * 3).copy(raw, row + 1); else raw.fill(y % 256, row + 1, row + 1 + w * 3); }
  const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]); const o = Buffer.alloc(b.length + 8); o.writeUInt32BE(data.length, 0); b.copy(o, 4); o.writeUInt32BE(crc32(b), b.length + 4); return o; };
  const hdr = Buffer.alloc(13); hdr.writeUInt32BE(w, 0); hdr.writeUInt32BE(h, 4); hdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const upload = async (bytes, label) => {
  const form = new FormData();
  form.append('operations', JSON.stringify({ query: 'mutation($file: Upload!, $field: String!) { uploadFilesFieldFileByUniversalIdentifier(file: $file, fieldMetadataUniversalIdentifier: $field) { id } }', variables: { file: null, field: MEDIA_FILE_FIELD } }));
  form.append('map', JSON.stringify({ 0: ['variables.file'] }));
  form.append('0', new Blob([bytes], { type: 'image/png' }), label);
  const t0 = performance.now();
  const res = await fetch(`${SERVER}/metadata`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'x-apollo-operation-name': 'upload' }, body: form });
  const body = await res.json();
  timings.push({ op: 'upload photo', ms: performance.now() - t0 });
  if (body.errors?.length) throw new Error(`upload: ${body.errors.map((e) => e.message).join(' | ')}`);
  return body.data.uploadFilesFieldFileByUniversalIdentifier;
};

const n = (i) => `${i + 1} (حمل)`;
const egp = (v) => ({ amountMicros: v * 1_000_000, currencyCode: 'EGP' });
const phone = (i) => ({ primaryPhoneNumber: `10999901${String(i % 100).padStart(2, '0')}`, primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' });
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const properties = [], people = [], listings = [];

const dad = async function* () {
  for (let i = 0; i < 25; i++) {
    yield async () => {
      const owner = await create('Person', { name: { firstName: 'مالك', lastName: n(i) }, phones: phone(i) });
      people.push(owner);
      const property = await create('Property', { name: `شقة ${n(i)}`, propertyType: 'APARTMENT', sizeM2: 90 + i });
      properties.push({ property, owner });
      await create('Sighting', { name: `يافطة ${n(i)}`, propertyId: property, source: 'SIGN', dealType: 'SALE', priceUnit: 'TOTAL', price: egp(1_000_000 + i * 10_000), seenAt: new Date().toISOString() });
    };
    yield () => list(pick(['properties', 'sightings', 'people']));
  }
};
const brother = async function* () {
  for (let i = 0; i < 15; i++) {
    yield async () => {
      while (properties.length <= i) await new Promise((r) => setTimeout(r, 500)); // Dad's properties come first
      const { property, owner } = properties[i];
      const listing = await create('Listing', { name: `بيع شقة ${n(i)}`, propertyId: property, ownerId: owner, dealType: 'SALE', status: 'AVAILABLE', askingPrice: egp(1_200_000 + i * 5_000), listedAt: new Date().toISOString() });
      listings.push(listing);
      for (let p = 0; p < 2; p++) {
        const file = await upload(photo(), `listing-${i}-${p}.png`);
        await create('Media', { name: `صورة ${n(i)}`, kind: 'PHOTO', stage: 'EDITED', shot: 'LIVING_ROOM', sortOrder: p + 1, visibility: 'PUBLIC', listingId: listing, file: [{ fileId: file.id, label: `listing-${i}-${p}.png` }] });
      }
    };
    for (let e = 0; e < 3; e++) yield async () => listings.length && update('Listing', pick(listings), { askingPrice: egp(1_100_000 + Math.floor(Math.random() * 400_000)), lastConfirmedAt: new Date().toISOString() });
  }
};
const mohamed = async function* () {
  for (let i = 0; i < 60; i++) {
    yield async () => {
      if (!people.length) return list('people');
      await create('Call', { name: `مكالمة ${n(i)}`, personId: pick(people), channel: pick(['PHONE', 'WHATSAPP']), outcome: pick(['NO_ANSWER', 'CALL_BACK', 'INTERESTED']), calledAt: new Date().toISOString() });
    };
    if (i % 12 < 5) yield async () => people.length && update('Person', pick(people), { temperature: pick(['HOT', 'WARM', 'RESEARCHING']), followUpAt: new Date(Date.now() + 86_400_000).toISOString() });
    yield async () => { const { listings: l } = await list('listings'); if (l.edges.length) await open('listing', pick(l.edges).node.id); };
    yield () => list(pick(['people', 'calls', 'matches', 'properties']));
  }
};

const steps = await Promise.all([dad, brother, mohamed].map(async (user) => { const a = []; for await (const s of user()) a.push(s); return a; }));
const total = steps.reduce((s, a) => s + a.length, 0);
const gap = (MINUTES * 60_000) / Math.max(...steps.map((a) => a.length));
const t0 = Date.now();
let errors = 0;
await Promise.all(steps.map(async (userSteps) => {
  for (const [i, step] of userSteps.entries()) {
    const wait = t0 + i * gap - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try { await step(); } catch (e) { errors++; console.error(String(e.message ?? e).slice(0, 300)); }
  }
}));
const byOp = {};
for (const { op, ms } of timings) (byOp[op] ??= []).push(ms);
const p = (a, q) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))];
console.log(JSON.stringify({
  minutes: MINUTES, steps: total, requests: timings.length, errors, seconds: Math.round((Date.now() - t0) / 1000),
  ops: Object.fromEntries(Object.entries(byOp).map(([op, a]) => [op, { n: a.length, p50: Math.round(p(a, 0.5)), p95: Math.round(p(a, 0.95)) }])),
}, null, 1));
if (errors) process.exitCode = 1;
