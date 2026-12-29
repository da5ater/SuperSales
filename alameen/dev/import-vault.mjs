#!/usr/bin/env node
// Loads Mohamed's Obsidian vault into the Al-Amin workspace (#52): the broker CSV as Offices (Company), the call
// notes as Calls, the deal notes as Deals. Prints the plan and writes nothing unless --apply. A row is created
// only when its fixed id exists in no state, live or in the trash, and is not in this workspace's import ledger
// (the ids every earlier apply created): Twenty empties the trash after 14 days, so without the ledger a row someone
// deleted would come back. A rerun writes nothing; existing rows are never updated.
// The ledger is <state dir>/vault-import-<workspaceId>.json, or ALAMEEN_IMPORT_LEDGER.
// Usage: import-vault.mjs <vault dir> [--apply] [--workspace ours] [--plan-only]
//   --plan-only skips the server (nothing exists yet) so the plan can be read offline.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chunk, localNumbersOf, MAX_RECORDS_PER_REQUEST, planImport } from './vault-import.mjs';

const DEV = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const vaultDir = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--workspace');
const APPLY = flag('--apply');
const PLAN_ONLY = flag('--plan-only');
if (!vaultDir || (APPLY && PLAN_ONLY)) {
  console.error('usage: import-vault.mjs <vault dir> [--apply] [--workspace ours] [--plan-only]');
  process.exit(2);
}

const markdownFiles = (folder) => {
  const root = join(vaultDir, folder);
  if (!existsSync(root)) return null;
  const found = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory).sort()) {
      const full = join(directory, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.toLowerCase().endsWith('.md')) found.push({ path: relative(vaultDir, full).split('\\').join('/'), text: readFileSync(full, 'utf8') });
    }
  };
  walk(root);
  return found;
};
// The CSV is named by date (2026-11-27 brokers.csv): take the newest brokers file when the date changes.
const brokersFile = () => {
  const folder = join(vaultDir, 'Research', 'fb-data');
  if (!existsSync(folder)) return null;
  const names = readdirSync(folder).filter((name) => /brokers.*\.csv$/i.test(name)).sort();
  return names.length ? join(folder, names[names.length - 1]) : null;
};

const csvPath = brokersFile();
const calls = markdownFiles('07 Calls');
const deals = markdownFiles('05 Deals');
console.log(`vault ${vaultDir}`);
for (const [label, present] of [['brokers csv', csvPath], ['07 Calls', calls], ['05 Deals', deals]]) if (!present) console.log(`missing source: ${label}`);

// Server access mirrors seed.mjs: ALAMEEN_BACKEND=native uses the desktop shell's env file and state dir.
let gql = null;
let ledgerPath = null;
if (!PLAN_ONLY) {
  const NATIVE = process.env.ALAMEEN_BACKEND === 'native';
  const env = Object.fromEntries(readFileSync(NATIVE ? process.env.ALAMEEN_ENV_FILE : join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s)));
  const SERVER = `http://localhost:${env.SERVER_PORT}`;
  const WORKSPACE = execFileSync(join(DEV, 'workspace-id.sh'), [option('--workspace', 'ours')], { encoding: 'utf8' }).trim();
  const key = execFileSync(join(DEV, 'workspace-key.sh'), [WORKSPACE], { encoding: 'utf8' }).trim();
  ledgerPath = process.env.ALAMEEN_IMPORT_LEDGER || join(NATIVE ? env.RUN_DIR : join(DEV, '.run'), `vault-import-${WORKSPACE}.json`);
  gql = async (query, variables) => {
    const res = await fetch(`${SERVER}/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, variables }),
    });
    const body = await res.json();
    // An API key gets 100 requests a minute and a real vault needs more: wait the limit out rather than stop halfway.
    if (body.errors?.some((e) => e.message.startsWith('Limit reached'))) {
      console.log('(API key rate limit: waiting a minute)');
      await new Promise((resolve) => setTimeout(resolve, 61_000));
      return gql(query, variables);
    }
    if (body.errors?.length) throw new Error(`graphql: ${body.errors.map((e) => e.message).join(' | ')}`);
    return body.data;
  };
}

// Every row in any state, so a trashed office's phone still counts as taken.
const anyState = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
// Each local number to the record holding it, by every phone (primary and additional). A live record wins over a
// trashed one, and a person merged into another is never linked: the merge leaves the trashed duplicate's phones.
const phoneMap = async (plural) => {
  const merged = plural === 'people' ? ' mergedIntoId name { firstName lastName }' : '';
  const byPhone = new Map();
  const live = new Set();
  let after = null;
  for (;;) {
    const page = (await gql(`query($after: String) { ${plural}(first: ${MAX_RECORDS_PER_REQUEST}, after: $after, filter: { ${anyState} }) {
      edges { node { id deletedAt${merged} phones { primaryPhoneNumber primaryPhoneCountryCode primaryPhoneCallingCode additionalPhones } } } pageInfo { hasNextPage endCursor } } }`, { after }))[plural];
    for (const { node } of page.edges) {
      if (plural === 'people') {
        peopleById.set(node.id, node);
        if (node.deletedAt || node.mergedIntoId) continue;
        for (const local of localNumbersOf(node.phones)) {
          byPhone.set(local, byPhone.has(local) ? null : node.id);
        }
        continue;
      }
      for (const local of localNumbersOf(node.phones)) {
        if (byPhone.has(local) && (live.has(local) || node.deletedAt)) continue;
        byPhone.set(local, node.id);
        if (!node.deletedAt) live.add(local);
      }
    }
    if (!page.pageInfo.hasNextPage) return byPhone;
    after = page.pageInfo.endCursor;
  }
};
const peopleById = new Map();
const existing = PLAN_ONLY
  ? { officeIdByPhone: new Map(), personIdByPhone: new Map() }
  : { officeIdByPhone: await phoneMap('companies'), personIdByPhone: await phoneMap('people'), peopleById };

const plan = planImport({ brokersCsv: csvPath ? readFileSync(csvPath, 'utf8') : null, calls: calls ?? [], deals: deals ?? [], existing });

// [plan key, label, GraphQL plural, create mutation, input type]
const OBJECTS = [
  ['companies', 'offices', 'companies', 'createCompanies', 'CompanyCreateInput'],
  ['people', 'people', 'people', 'createPeople', 'PersonCreateInput'],
  ['calls', 'calls', 'calls', 'createCalls', 'CallCreateInput'],
  ['deals', 'deals', 'deals', 'createDeals', 'DealCreateInput'],
  ['notes', 'notes', 'notes', 'createNotes', 'NoteCreateInput'],
  ['noteTargets', 'note targets', 'noteTargets', 'createNoteTargets', 'NoteTargetCreateInput'],
];
const rowLabel = (row) => row.name?.firstName ? [row.name.firstName, row.name.lastName].filter(Boolean).join(' ') : (row.name ?? row.title ?? row.id);

const idsInAnyState = async (plural, ids) => {
  const found = new Set();
  for (const part of chunk(ids)) {
    const data = await gql(`query($ids: [UUID!]) { ${plural}(first: ${MAX_RECORDS_PER_REQUEST}, filter: { id: { in: $ids }, ${anyState} }) { edges { node { id } } } }`, { ids: part });
    for (const { node } of data[plural].edges) found.add(node.id);
  }
  return found;
};
const imported = new Set(ledgerPath && existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')).ids : []);
const remember = (ids) => {
  for (const id of ids) imported.add(id);
  mkdirSync(dirname(ledgerPath), { recursive: true });
  writeFileSync(ledgerPath, JSON.stringify({ ids: [...imported] }, null, 1));
};

// What --apply would create: rows in no state and never imported before. The dry run asks the same, read-only.
const fresh = {};
for (const [key, , plural] of OBJECTS) {
  const found = PLAN_ONLY ? new Set() : await idsInAnyState(plural, plan[key].map((row) => row.id));
  fresh[key] = plan[key].filter((row) => !found.has(row.id) && !imported.has(row.id));
}

console.log(`\nplan${PLAN_ONLY ? ' (offline: nothing in the workspace is known)' : ''}`);
for (const [key, label] of OBJECTS) {
  const already = plan[key].length - fresh[key].length;
  console.log(`  ${fresh[key].length} ${label}${already ? ` (${already} already imported)` : ''}`);
  if (['notes', 'noteTargets'].includes(key)) continue;
  for (const row of fresh[key]) console.log(`    + ${rowLabel(row)}`);
}
for (const { source, reason } of plan.skipped) console.log(`  skipped ${source}: ${reason}`);
for (const { source, key } of plan.unknown) console.log(`  unknown ${source}: ${key}`);

if (!APPLY) {
  console.log('\ndry run: nothing written. Add --apply to write.');
  process.exit(0);
}

let createdAny = false;
for (const [key, label, , mutation, inputType] of OBJECTS) {
  for (const part of chunk(fresh[key])) {
    await gql(`mutation($data: [${inputType}!]!) { ${mutation}(data: $data) { id } }`, { data: part });
    remember(part.map((row) => row.id));
  }
  if (fresh[key].length) {
    createdAny = true;
    console.log(`created ${fresh[key].length} ${label}`);
  }
}
if (!createdAny) console.log('nothing to import: every row is already in the workspace');
