#!/usr/bin/env node
// The app's two jobs at a real data size, in our workspace: N stale sale listings (default 250, more than Twenty's
// 200-row write limit), each on its own property in one probe area with four sale sightings.
//   node .claude/skills/verify/jobs-at-scale.mjs create [n]   make the probes, in writes of 200 or fewer
//   node .claude/skills/verify/jobs-at-scale.mjs run <job>    run area-price-rollup or listing-freshness now
//   node .claude/skills/verify/jobs-at-scale.mjs state        what the jobs left on the probes
//   node .claude/skills/verify/jobs-at-scale.mjs clear        clear the derived values and tasks, keep the probes
//   node .claude/skills/verify/jobs-at-scale.mjs remove       destroy the probes and their tasks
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
const OURS = execFileSync(join(DEV, 'workspace-id.sh'), ['ours'], { encoding: 'utf8' }).trim();
const token = execFileSync(join(DEV, 'workspace-key.sh'), [OURS], { encoding: 'utf8' }).trim();

const post = async (path, query, variables = {}) => {
  const res = await fetch(`${SERVER}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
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

  async run(name) {
    const fn = (await post('metadata', '{ findManyLogicFunctions { id name } }')).findManyLogicFunctions.find((f) => f.name === name);
    if (!fn) throw new Error(`no logic function ${name}`);
    const started = Date.now();
    const { executeOneLogicFunction: result } = await post(
      'metadata',
      'mutation($input: ExecuteOneLogicFunctionInput!) { executeOneLogicFunction(input: $input) { data status error } }',
      { input: { id: fn.id, payload: {} } },
    );
    console.log(JSON.stringify({ job: name, status: result.status, wallMs: Date.now() - started, summary: result.data, error: result.error?.errorMessage }));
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
