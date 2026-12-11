#!/usr/bin/env node
// The app's two jobs at a real data size, in our workspace: N stale sale listings (default 250, more than Twenty's
// 200-row write limit), each on its own property in one probe area with four sale sightings.
//   node .claude/skills/verify/jobs-at-scale.mjs create [n]   make the probes, in writes of 200 or fewer
//   node .claude/skills/verify/jobs-at-scale.mjs run <job>    run area-price-rollup or listing-freshness now
//   node .claude/skills/verify/jobs-at-scale.mjs state        what the jobs left on the probes
//   node .claude/skills/verify/jobs-at-scale.mjs clear        clear the derived values and tasks, keep the probes
//   node .claude/skills/verify/jobs-at-scale.mjs remove       destroy the probes and their tasks
// And a match backlog: B buyers, each with one wish (1M to 2M) on a probe area, and L listings there at 1.5M,
// so every pair fits (B x L Matches to make).
//   node .claude/skills/verify/jobs-at-scale.mjs match-create [buyers] [listings]   default 15 x 250 = 3,750 pairs
//   node .claude/skills/verify/jobs-at-scale.mjs run <job> [nowIso]   also match-recent or match-nightly; samples
//                                                    the worker's RSS and Redis while the job runs
//   node .claude/skills/verify/jobs-at-scale.mjs match-state    Matches per probe buyer
//   node .claude/skills/verify/jobs-at-scale.mjs match-touch    edit every probe wish, so match-recent sees them changed
//   node .claude/skills/verify/jobs-at-scale.mjs match-remove   destroy the probe buyers, wishes and their Matches
// And a broker backlog: P posters, each with three group posts of the same three probe properties, so every poster
// is HIGH and the first broker-nightly writes all P with one value (P > 200 proves the write is chunked).
//   node .claude/skills/verify/jobs-at-scale.mjs broker-create [posters]   default 250
//   node .claude/skills/verify/jobs-at-scale.mjs run broker-nightly
//   node .claude/skills/verify/jobs-at-scale.mjs broker-remove             destroy the posters, their sightings and properties
// And a lead backlog: N buyers at اتواصل, silent for three days, so the first lead-lifecycle run nudges all N (N > 200
// proves the creates are chunked) and the second writes nothing.
//   node .claude/skills/verify/jobs-at-scale.mjs lead-create [buyers]   default 250; waits for their created events
//   node .claude/skills/verify/jobs-at-scale.mjs run lead-lifecycle
//   node .claude/skills/verify/jobs-at-scale.mjs lead-remove            destroy the buyers, their tasks and events
// Probes are named "حمل تجربة …" and are destroyed, not soft-deleted, so no load data stays behind.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PREFIX = 'حمل تجربة';
const DEV = join(dirname(fileURLToPath(import.meta.url)), '../../../alameen/dev');
const env = Object.fromEntries(
  readFileSync(join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => l.split('=')),
);
const SERVER = `http://localhost:${env.SERVER_PORT}`;
const REDIS = `${env.COMPOSE_PROJECT_NAME}-redis-1`;
const OURS = execFileSync(join(DEV, 'workspace-id.sh'), ['ours'], { encoding: 'utf8' }).trim();
const token = execFileSync(join(DEV, 'workspace-key.sh'), [OURS], { encoding: 'utf8' }).trim();

const post = async (path, query, variables = {}) => {
  const res = await fetch(`${SERVER}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  // Twenty allows a dev API key 100 requests a minute (the jobs' own token is not held to it): wait it out.
  if (body.errors?.some((e) => e.message.startsWith('Limit reached'))) {
    await new Promise((resolve) => setTimeout(resolve, 61_000));
    return post(path, query, variables);
  }
  if (body.errors?.length) throw new Error(`${path}: ${body.errors.map((e) => e.message).join(' | ')}`);
  return body.data;
};
const gql = (query, variables) => post('graphql', query, variables);
const chunks = (rows, size = 200) => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const egp = (pounds) => ({ amountMicros: pounds * 1_000_000, currencyCode: 'EGP' });
const withDeleted = '{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }';

const readAll = async (plural, fields, filter) => {
  const rows = [];
  let after = null;
  do {
    const page = (await gql(`query($after: String) { ${plural}(first: 200, after: $after, filter: ${filter}) {
      edges { node { ${fields} } } pageInfo { hasNextPage endCursor } } }`, { after }))[plural];
    rows.push(...page.edges.map((e) => e.node));
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return rows;
};
const createMany = async (plural, singular, rows) => {
  const ids = [];
  for (const chunk of chunks(rows)) {
    ids.push(...(await gql(`mutation($data: [${singular}CreateInput!]!) { create${plural}(data: $data) { id } }`, { data: chunk }))[`create${plural}`].map((r) => r.id));
  }
  return ids;
};
const named = `{ name: { startsWith: ${JSON.stringify(PREFIX)} }, and: [${withDeleted}] }`;
const probeListings = () => readAll('listings', 'id name status lastConfirmedAt askingGapPercent', named);
const probeTaskTargets = async (listingIds) => {
  const targets = [];
  for (const chunk of chunks(listingIds)) {
    targets.push(...(await readAll('taskTargets', 'id taskId targetListingId task { id title status deletedAt }', `{ targetListingId: { in: ${JSON.stringify(chunk)} }, and: [${withDeleted}] }`)));
  }
  return targets;
};
const destroy = async (plural, ids) => {
  for (const chunk of chunks(ids)) await gql(`mutation { destroy${plural}(filter: { id: { in: ${JSON.stringify(chunk)} } }) { id } }`);
};

// The worker's whole process tree (job runs are child processes) in MiB, and Redis's used memory in MiB.
const workerMiB = () => {
  const [pid] = readFileSync(join(DEV, '.run/worker.pid'), 'utf8').trim().split(/\s+/);
  const tree = execFileSync('ps', ['-e', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const ids = new Set([Number(pid)]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [p, pp] of tree) if (ids.has(pp) && !ids.has(p)) ids.add(p), (grew = true);
  }
  return Math.round(tree.filter(([p]) => ids.has(p)).reduce((sum, [, , rss]) => sum + rss, 0) / 1024);
};
const redisMiB = () =>
  Math.round(Number(/used_memory:(\d+)/.exec(execFileSync('docker', ['exec', REDIS, 'redis-cli', 'info', 'memory'], { encoding: 'utf8' }))[1]) / 1048576);

const matchProbe = {
  people: () => readAll('people', 'id', `{ name: { firstName: { eq: ${JSON.stringify(PREFIX)} }, lastName: { startsWith: "مشتري" } } }`),
  wishes: () => readAll('wishes', 'id buyerId', named),
};

const brokerProbe = {
  people: () => readAll('people', 'id', `{ name: { firstName: { eq: ${JSON.stringify(PREFIX)} }, lastName: { startsWith: "سمسار" } }, and: [${withDeleted}] }`),
  named: `{ name: { startsWith: ${JSON.stringify(`${PREFIX} سمسار`)} }, and: [${withDeleted}] }`,
};

const leadProbe = {
  people: () => readAll('people', 'id', `{ name: { firstName: { eq: ${JSON.stringify(PREFIX)} }, lastName: { startsWith: "عميل ساكت" } }, and: [${withDeleted}] }`),
};
const eventsAbout = async (ids) => {
  const found = [];
  for (const chunk of chunks(ids)) found.push(...(await readAll('opsEvents', 'id', `{ or: [{ personId: { in: ${JSON.stringify(chunk)} } }, { subjectId: { in: ${JSON.stringify(chunk)} } }], and: [${withDeleted}] }`)));
  return found.map((e) => e.id);
};

const commands = {
  async create(n = '250') {
    const count = Number(n);
    const [areaId] = await createMany('Areas', 'Area', [{ name: `${PREFIX} منطقة` }]);
    const propertyIds = await createMany('Properties', 'Property', Array.from({ length: count }, (_, i) => ({
      name: `${PREFIX} عقار ${i}`, areaId, sizeM2: 100 + i,
    })));
    await createMany('Sightings', 'Sighting', [20_000, 21_000, 22_000, 23_000].map((price, i) => ({
      name: `${PREFIX} ظهور ${i}`, propertyId: propertyIds[i], dealType: 'SALE', priceUnit: 'PER_M2', price: egp(price), seenAt: daysAgo(1),
    })));
    // Asking prices spread so almost every listing gets its own gap.
    await createMany('Listings', 'Listing', propertyIds.map((propertyId, i) => ({
      name: `${PREFIX} عرض ${i}`, propertyId, dealType: 'SALE', status: 'AVAILABLE', lastConfirmedAt: daysAgo(31),
      askingPrice: egp(Math.round(21_500 * (100 + i) * (1 + (i % 61) / 100))),
    })));
    console.log(`created 1 area, ${count} properties, 4 sightings, ${count} stale sale listings`);
  },

  async run(name, now) {
    const fn = (await post('metadata', '{ findManyLogicFunctions { id name } }')).findManyLogicFunctions.find((f) => f.name === name);
    if (!fn) throw new Error(`no logic function ${name}`);
    const before = { workerMiB: workerMiB(), redisMiB: redisMiB() };
    const peak = { ...before };
    const sampler = setInterval(() => {
      peak.workerMiB = Math.max(peak.workerMiB, workerMiB());
      peak.redisMiB = Math.max(peak.redisMiB, redisMiB());
    }, 500);
    const started = Date.now();
    const { executeOneLogicFunction: result } = await post(
      'metadata',
      'mutation($input: ExecuteOneLogicFunctionInput!) { executeOneLogicFunction(input: $input) { data status error } }',
      { input: { id: fn.id, payload: now ? { now } : {} } },
    );
    clearInterval(sampler);
    console.log(JSON.stringify({ job: name, status: result.status, wallMs: Date.now() - started, before, peak, summary: result.data, error: result.error?.errorMessage }));
  },

  async 'match-create'(b = '15', l = '250') {
    const [buyers, listings] = [Number(b), Number(l)];
    // A second call adds to the same probe area.
    const area = `${PREFIX} منطقة مطابقة`;
    const [found] = await readAll('areas', 'id', `{ name: { eq: ${JSON.stringify(area)} } }`);
    const areaId = found?.id ?? (await createMany('Areas', 'Area', [{ name: area }]))[0];
    const offset = (await matchProbe.people()).length;
    const propertyIds = await createMany('Properties', 'Property', Array.from({ length: listings }, (_, i) => ({
      name: `${PREFIX} عقار مطابقة ${Date.now()}-${i}`, areaId, sizeM2: 120, propertyType: 'APARTMENT',
    })));
    await createMany('Listings', 'Listing', propertyIds.map((propertyId, i) => ({
      name: `${PREFIX} عرض مطابقة ${i}`, propertyId, dealType: 'SALE', status: 'AVAILABLE', lastConfirmedAt: daysAgo(0), askingPrice: egp(1_500_000),
    })));
    const people = await createMany('People', 'Person', Array.from({ length: buyers }, (_, i) => ({
      name: { firstName: PREFIX, lastName: `مشتري ${offset + i}` }, buyerStage: 'QUALIFIED',
    })));
    const wishIds = await createMany('Wishes', 'Wish', people.map((buyerId, i) => ({
      name: `${PREFIX} طلب ${offset + i}`, buyerId, dealType: 'SALE', budgetMin: egp(1_000_000), budgetMax: egp(2_000_000),
    })));
    await createMany('WishAreas', 'WishArea', wishIds.map((wishId) => ({ wishId, areaId })));
    console.log(`created ${buyers} buyers with a wish each and ${listings} listings in one probe area: ${buyers * listings} fitting pairs`);
  },

  async 'broker-create'(n = '250') {
    const count = Number(n);
    const propertyIds = await createMany('Properties', 'Property', [0, 1, 2].map((i) => ({ name: `${PREFIX} سمسار عقار ${i}`, sizeM2: 100 })));
    const posters = await createMany('People', 'Person', Array.from({ length: count }, (_, i) => ({ name: { firstName: PREFIX, lastName: `سمسار ${i}` } })));
    await createMany('Sightings', 'Sighting', posters.flatMap((posterId, i) => propertyIds.map((propertyId, j) => ({
      name: `${PREFIX} سمسار بوست ${i}-${j}`, posterId, propertyId, source: 'FACEBOOK_GROUP', dealType: 'SALE', seenAt: daysAgo(1),
      postUrl: { primaryLinkUrl: `https://www.facebook.com/groups/load${j}/posts/${i}`, primaryLinkLabel: '' },
    }))));
    console.log(`created ${count} posters with 3 group posts each of the same 3 properties`);
  },

  async 'broker-remove'() {
    const sightings = await readAll('sightings', 'id', brokerProbe.named);
    await destroy('Sightings', sightings.map((r) => r.id));
    const properties = await readAll('properties', 'id', brokerProbe.named);
    await destroy('Properties', properties.map((r) => r.id));
    const people = await brokerProbe.people();
    await destroy('People', people.map((r) => r.id));
    console.log(`destroyed ${people.length} posters, ${sightings.length} sightings, ${properties.length} properties`);
  },

  async 'lead-create'(n = '250') {
    const count = Number(n);
    // DIRECT_OUTREACH: their reply speed is not measured, so the run's writes are the chain's alone.
    const people = await createMany('People', 'Person', Array.from({ length: count }, (_, i) => ({
      name: { firstName: PREFIX, lastName: `عميل ساكت ${i}` }, buyerStage: 'STARTED', leadSource: 'DIRECT_OUTREACH', createdAt: daysAgo(3),
    })));
    // Each create fires the person.created trigger (one node run per row): wait until all of them have written
    // their event, so a job run measured next carries none of that load.
    for (const end = Date.now() + 300_000; ; await new Promise((resolve) => setTimeout(resolve, 5_000))) {
      const events = (await eventsAbout(people)).length;
      if (events >= count) break;
      if (Date.now() > end) throw new Error(`only ${events} of ${count} person.created events after 5 minutes`);
    }
    console.log(`created ${count} buyers at STARTED, silent for 3 days; their created events are in`);
  },

  async 'lead-remove'() {
    const people = (await leadProbe.people()).map((p) => p.id);
    const targets = [];
    for (const chunk of chunks(people)) targets.push(...(await readAll('taskTargets', 'id taskId', `{ targetPersonId: { in: ${JSON.stringify(chunk)} }, and: [${withDeleted}] }`)));
    await destroy('TaskTargets', targets.map((t) => t.id));
    await destroy('Tasks', [...new Set(targets.map((t) => t.taskId))]);
    const events = await eventsAbout(people);
    await destroy('OpsEvents', events);
    await destroy('People', people);
    console.log(`destroyed ${people.length} buyers, ${targets.length} task targets and their tasks, ${events.length} events`);
  },

  async 'match-state'() {
    const wishes = await matchProbe.wishes();
    const perBuyer = new Map(wishes.map((w) => [w.buyerId, 0]));
    for (const chunk of chunks(wishes.map((w) => w.id))) {
      for (const m of await readAll('matches', 'buyerId', `{ wishId: { in: ${JSON.stringify(chunk)} } }`)) perBuyer.set(m.buyerId, perBuyer.get(m.buyerId) + 1);
    }
    const counts = [...perBuyer.values()];
    // How many buyers hold how many Matches: a run that served buyers in turn leaves few distinct counts.
    const buyersByCount = Object.fromEntries([...counts.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map())].sort((x, y) => x[0] - y[0]));
    console.log(JSON.stringify({ buyers: counts.length, matches: counts.reduce((a, n) => a + n, 0), buyersByCount }));
  },

  async 'match-touch'() {
    const wishes = await matchProbe.wishes();
    for (const chunk of chunks(wishes.map((w) => w.id))) {
      await gql(`mutation($ids: [UUID!]) { updateWishes(filter: { id: { in: $ids } }, data: { notes: "${new Date().toISOString()}" }) { id } }`, { ids: chunk });
    }
    console.log(`touched ${wishes.length} wishes`);
  },

  async 'match-remove'() {
    const wishes = await readAll('wishes', 'id', named);
    let matches = 0;
    for (const chunk of chunks(wishes.map((w) => w.id))) {
      const ids = (await readAll('matches', 'id', `{ wishId: { in: ${JSON.stringify(chunk)} }, and: [${withDeleted}] }`)).map((m) => m.id);
      await destroy('Matches', ids);
      matches += ids.length;
      await destroy('WishAreas', (await readAll('wishAreas', 'id', `{ wishId: { in: ${JSON.stringify(chunk)} }, and: [${withDeleted}] }`)).map((a) => a.id));
    }
    await destroy('Wishes', wishes.map((w) => w.id));
    await destroy('People', (await readAll('people', 'id', `{ name: { firstName: { eq: ${JSON.stringify(PREFIX)} }, lastName: { startsWith: "مشتري" } }, and: [${withDeleted}] }`)).map((p) => p.id));
    console.log(`destroyed ${matches} matches, ${wishes.length} wishes and their buyers; run "remove" for the listings and area`);
  },

  async state() {
    const listings = (await probeListings()).filter((l) => !l.deletedAt);
    const targets = await probeTaskTargets(listings.map((l) => l.id));
    const tasksByListing = new Map();
    for (const t of targets) if (t.task && !t.task.deletedAt) tasksByListing.set(t.targetListingId, [...(tasksByListing.get(t.targetListingId) ?? []), t.task]);
    const count = (values) => Object.fromEntries([...values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map())].sort());
    console.log(JSON.stringify({
      listings: listings.length,
      status: count(listings.map((l) => l.status)),
      tasksPerListing: count(listings.map((l) => (tasksByListing.get(l.id) ?? []).length)),
      taskStatus: count([...tasksByListing.values()].flat().map((t) => t.status)),
      withGap: listings.filter((l) => l.askingGapPercent !== null).length,
    }));
  },

  async clear() {
    const listings = await probeListings();
    const targets = await probeTaskTargets(listings.map((l) => l.id));
    await destroy('TaskTargets', targets.map((t) => t.id));
    await destroy('Tasks', [...new Set(targets.map((t) => t.taskId))]);
    const ids = listings.map((l) => l.id);
    for (const chunk of chunks(ids)) {
      await gql(`mutation($ids: [UUID!]) { updateListings(filter: { id: { in: $ids } }, data: { askingGapPercent: null, status: AVAILABLE, lastConfirmedAt: "${daysAgo(31)}" }) { id } }`, { ids: chunk });
    }
    const properties = await readAll('properties', 'id', named);
    for (const chunk of chunks(properties.map((p) => p.id))) {
      await gql(`mutation($ids: [UUID!]) { updateProperties(filter: { id: { in: $ids } }, data: { marketEstimate: { amountMicros: null, currencyCode: "EGP" } }) { id } }`, { ids: chunk });
    }
    const [area] = await readAll('areas', 'id', named);
    if (area) await gql(`mutation { updateArea(id: "${area.id}", data: { medianPricePerM2: { amountMicros: null, currencyCode: "EGP" } }) { id } }`);
    console.log(`cleared ${targets.length} task targets, ${listings.length} listings, ${properties.length} properties`);
  },

  async remove() {
    const listings = await probeListings();
    const targets = await probeTaskTargets(listings.map((l) => l.id));
    await destroy('TaskTargets', targets.map((t) => t.id));
    await destroy('Tasks', [...new Set(targets.map((t) => t.taskId))]);
    await destroy('Listings', listings.map((l) => l.id));
    for (const [plural, read] of [['Sightings', 'sightings'], ['Properties', 'properties'], ['Areas', 'areas']]) {
      await destroy(plural, (await readAll(read, 'id', named)).map((r) => r.id));
    }
    const left = await Promise.all(['listings', 'properties', 'sightings', 'areas'].map(async (p) => (await readAll(p, 'id', named)).length));
    console.log(`destroyed ${listings.length} listings, ${targets.length} task targets; left: ${left.join(', ')}`);
  },
};

const [command, ...args] = process.argv.slice(2);
if (!commands[command]) {
  console.error(`usage: jobs-at-scale.mjs ${Object.keys(commands).join('|')}`);
  process.exit(2);
}
await commands[command](...args);
