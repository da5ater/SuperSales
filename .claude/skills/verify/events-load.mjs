#!/usr/bin/env node
// What the CRM event triggers cost on the dev stack, in our workspace (features/events.md):
//   (a) 30 single buyer-stage edits through the API, 2 s apart: latency of each event = its createdAt (written)
//       minus its occurredAt (the person's updatedAt), p50 and p95;
//   (b) 200 listings created in one request: the worker's RSS sampled every 250 ms (peak over the start), the time
//       until the 200th event is written, 200 rows and no listing with two;
//   (c) Redis used memory before and after.
//   node .claude/skills/verify/events-load.mjs           measure, then destroy the probes and their events
//   node .claude/skills/verify/events-load.mjs control   the baseline for (b): 200 properties in one request
//                                                        (Property has no event trigger), same sampling
//   node .claude/skills/verify/events-load.mjs remove    only destroy what an interrupted run left
// Probes are named "حمل أحداث تجربة …" (SOLD listings, so no match job picks them up) and are destroyed, not
// soft-deleted, so no load data stays behind.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PREFIX = 'حمل أحداث تجربة';
const FLAT = 'a1a00000-0000-4000-8000-000002000001';
const DEV = join(dirname(fileURLToPath(import.meta.url)), '../../../alameen/dev');
const env = Object.fromEntries(
  readFileSync(join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)),
);
const SERVER = `http://localhost:${env.SERVER_PORT}`;
const REDIS = `${env.COMPOSE_PROJECT_NAME}-redis-1`;
const OURS = execFileSync(join(DEV, 'workspace-id.sh'), ['ours'], { encoding: 'utf8' }).trim();
const token = execFileSync(join(DEV, 'workspace-key.sh'), [OURS], { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const gql = async (query, variables = {}) => {
  const res = await fetch(`${SERVER}/graphql`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  // A dev API key gets 100 requests a minute: wait it out.
  if (body.errors?.some((e) => e.message.startsWith('Limit reached'))) {
    console.log('  (dev API key rate limit: waiting a minute)');
    await sleep(61_000);
    return gql(query, variables);
  }
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join(' | '));
  return body.data;
};
const readAll = async (plural, fields, filter) => {
  const rows = [];
  for (let after = null, more = true; more; ) {
    const page = (await gql(`query($after: String) { ${plural}(first: 200, after: $after, filter: ${filter}) {
      edges { node { ${fields} } } pageInfo { hasNextPage endCursor } } }`, { after }))[plural];
    rows.push(...page.edges.map((e) => e.node));
    after = page.pageInfo.endCursor;
    more = page.pageInfo.hasNextPage;
  }
  return rows;
};
const count = async (plural, filter) => (await gql(`{ ${plural}(filter: ${filter}) { totalCount } }`))[plural].totalCount;
const destroy = async (plural, ids) => {
  for (let i = 0; i < ids.length; i += 200) await gql(`mutation { destroy${plural}(filter: { id: { in: ${JSON.stringify(ids.slice(i, i + 200))} } }) { id } }`);
};

// The worker's whole process tree (each trigger run is a child node process) in MiB. The pid file holds
// "<pid> <start time>"; a pid whose start time or command line differs is a reused one, not our worker.
const workerPid = () => {
  const [pid, started] = readFileSync(join(DEV, '.run/worker.pid'), 'utf8').trim().split(/\s+/);
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
  const cmdline = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
  if (stat.slice(stat.lastIndexOf(') ') + 2).split(' ')[19] !== started || !cmdline.includes('dist/queue-worker/queue-worker.js')) {
    throw new Error(`the worker pid file names ${pid}, which is not the running worker: run alameen/dev/up.sh`);
  }
  return Number(pid);
};
const workerMiB = (pid) => {
  const tree = execFileSync('ps', ['-e', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const ids = new Set([pid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [p, pp] of tree) if (ids.has(pp) && !ids.has(p)) ids.add(p), (grew = true);
  }
  return Math.round(tree.filter(([p]) => ids.has(p)).reduce((sum, [, , rss]) => sum + rss, 0) / 1024);
};
const redisMiB = () =>
  Number(/used_memory:(\d+)/.exec(execFileSync('docker', ['exec', REDIS, 'redis-cli', 'info', 'memory'], { encoding: 'utf8' }))[1]) / 1048576;
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};

const remove = async () => {
  const people = await readAll('people', 'id', `{ name: { firstName: { eq: ${JSON.stringify(PREFIX)} } } }`);
  const listings = await readAll('listings', 'id', `{ name: { startsWith: ${JSON.stringify(PREFIX)} } }`);
  const properties = await readAll('properties', 'id', `{ name: { startsWith: ${JSON.stringify(PREFIX)} } }`);
  const events = await readAll('opsEvents', 'id', `{ name: { like: ${JSON.stringify(`%${PREFIX}%`)} } }`);
  await destroy('OpsEvents', events.map((e) => e.id));
  await destroy('Listings', listings.map((l) => l.id));
  await destroy('Properties', properties.map((p) => p.id));
  await destroy('People', people.map((p) => p.id));
  console.log(`destroyed ${events.length} events, ${listings.length} listings, ${properties.length} properties, ${people.length} people`);
};

const measure = async () => {
  const pid = workerPid();
  const redisBefore = redisMiB();
  const idle = workerMiB(pid);
  console.log(`before: worker ${idle} MiB, Redis ${redisBefore.toFixed(1)} MiB`);

  // (a) One edit at a time, 2 s apart, so each event's latency is its own and not a queue's.
  const { createPerson: person } = await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(PREFIX)}, lastName: "${Date.now()}" },
    buyerStage: STARTED }) { id } }`);
  const stages = ['QUALIFIED', 'CALL_BOOKED'];
  for (let i = 0; i < 30; i++) {
    await gql(`mutation { updatePerson(id: "${person.id}", data: { buyerStage: ${stages[i % 2]} }) { id } }`);
    await sleep(2000);
  }
  const stageFilter = `{ eventType: { eq: "crm.lead.stage_changed" }, personId: { eq: "${person.id}" } }`;
  for (let waited = 0; (await count('opsEvents', stageFilter)) < 30 && waited < 60_000; waited += 3000) await sleep(3000);
  const moves = await readAll('opsEvents', 'id occurredAt createdAt', stageFilter);
  const latencies = moves.map((e) => Date.parse(e.createdAt) - Date.parse(e.occurredAt));
  console.log(
    `(a) ${moves.length}/30 stage events; latency p50 ${percentile(latencies, 50)} ms, p95 ${percentile(latencies, 95)} ms, max ${Math.max(...latencies)} ms`,
  );

  // (b) 200 listings in one request: 200 trigger runs, each a node process in the worker.
  const peak = { worker: idle };
  const sampler = setInterval(() => (peak.worker = Math.max(peak.worker, workerMiB(pid))), 250);
  const rows = Array.from({ length: 200 }, (_, i) => ({
    name: `${PREFIX} عرض ${i}`,
    propertyId: FLAT,
    dealType: 'SALE',
    status: 'SOLD',
    askingPrice: { amountMicros: 1_500_000_000_000, currencyCode: 'EGP' },
  }));
  const started = Date.now();
  const created = (await gql('mutation($data: [ListingCreateInput!]!) { createListings(data: $data) { id } }', { data: rows })).createListings;
  const createdMs = Date.now() - started;
  const listingFilter = `{ eventType: { eq: "crm.listing.created" }, name: { like: ${JSON.stringify(`%${PREFIX}%`)} } }`;
  for (const deadline = Date.now() + 300_000; (await count('opsEvents', listingFilter)) < 200 && Date.now() < deadline; ) await sleep(3000);
  await sleep(2000); // the processes of the last chunk exit
  clearInterval(sampler);
  const events = await readAll('opsEvents', 'id listingId createdAt', listingFilter);
  const perListing = new Map();
  for (const e of events) perListing.set(e.listingId, (perListing.get(e.listingId) ?? 0) + 1);
  const twice = [...perListing.values()].filter((c) => c > 1).length;
  const lastWritten = Math.max(...events.map((e) => Date.parse(e.createdAt)));
  console.log(
    `(b) ${created.length} listings created in ${createdMs} ms; ${events.length} events for ${perListing.size} listings (${twice} with more than one); ` +
      `last written ${((lastWritten - started) / 1000).toFixed(1)} s after the create; worker peak ${peak.worker} MiB (+${peak.worker - idle} MiB over ${idle})`,
  );

  const redisAfter = redisMiB();
  console.log(`(c) Redis ${redisBefore.toFixed(1)} -> ${redisAfter.toFixed(1)} MiB (+${(redisAfter - redisBefore).toFixed(1)}); worker now ${workerMiB(pid)} MiB`);
};

// The same 200-row write on an object with no event trigger, sampled the same way for the same 10 s: what Twenty's
// own work for a 200-row create costs the worker (timeline, audit, webhooks), without our trigger processes.
const control = async () => {
  const pid = workerPid();
  const idle = workerMiB(pid);
  const peak = { worker: idle };
  const sampler = setInterval(() => (peak.worker = Math.max(peak.worker, workerMiB(pid))), 250);
  const rows = Array.from({ length: 200 }, (_, i) => ({ name: `${PREFIX} عقار ${i}` }));
  const started = Date.now();
  const created = (await gql('mutation($data: [PropertyCreateInput!]!) { createProperties(data: $data) { id } }', { data: rows })).createProperties;
  const createdMs = Date.now() - started;
  await sleep(10_000);
  clearInterval(sampler);
  console.log(`(control) ${created.length} properties created in ${createdMs} ms; worker peak ${peak.worker} MiB (+${peak.worker - idle} MiB over ${idle}) in the 10 s after`);
};

try {
  if (process.argv[2] === 'control') await control();
  else if (process.argv[2] !== 'remove') await measure();
} finally {
  await remove();
}
