// Steps for the Desouk sample (features/desouq-sample.md, #37): seed.mjs loads it, a second run creates nothing,
// the freshness job flags its stale listings, auto-match matches its matching wishes and not the two that fit
// nothing, the broker job ranks its four brokers HIGH, and its pages open in the app. It makes no probes: the
// sample is the fixture, so there is nothing to clean up.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { DESOUQ } from '../../../alameen/dev/desouq-sample.mjs';

import { OURS, workspaceApi } from './api.mjs';

// Every object the sample writes, as [plural, its sample row count]: a second seed run must not change a total.
const OBJECTS = ['areas', 'companies', 'people', 'properties', 'listings', 'sightings', 'wishes', 'wishAreas', 'viewings', 'deals', 'dealPayments'];

export const desouqSampleSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql, runJob } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const seed = () => execFileSync('node', [join(DEV, 'seed.mjs')], { encoding: 'utf8' }).trim();
  const totals = async () => {
    const data = await gql(`{ ${OBJECTS.map((plural) => `${plural} { totalCount }`).join(' ')} }`);
    return Object.fromEntries(OBJECTS.map((plural) => [plural, data[plural].totalCount]));
  };
  const live = async (plural, ids, fields = 'id') =>
    (await gql(`{ ${plural}(filter: { id: { in: ${JSON.stringify(ids)} } }, first: 200) { edges { node { ${fields} } } } }`))[plural].edges.map((e) => e.node);

  return [
    {
      name: 'desouq-seed-twice',
      async run() {
        console.log(`     first seed: ${seed()}`);
        const before = await totals();
        const second = seed();
        console.log(`     second seed: ${second}`);
        const after = await totals();
        const changed = OBJECTS.filter((plural) => before[plural] !== after[plural]);
        if (changed.length) throw new Error(`a second seed run changed ${changed.map((p) => `${p} ${before[p]} → ${after[p]}`).join(', ')}`);
        if (/created/.test(second)) throw new Error(`the second seed run created rows: ${second}`);
        for (const [plural, ids] of [['listings', DESOUQ.listings], ['sightings', DESOUQ.sightings], ['people', DESOUQ.people], ['properties', DESOUQ.properties]]) {
          const found = (await live(plural, ids)).length;
          if (found !== ids.length) throw new Error(`${found} of the sample's ${ids.length} ${plural} are live`);
        }
        console.log(`     totals: ${JSON.stringify(after)}`);
      },
    },
    {
      name: 'desouq-stale-flagged',
      async run() {
        await runJob('listing-freshness');
        const listings = await live('listings', DESOUQ.staleListings, 'id name status');
        // WITHDRAWN once a stack is older than the 14 days the job gives an unconfirmed listing.
        const unflagged = listings.filter((l) => !['UNCONFIRMED', 'WITHDRAWN'].includes(l.status));
        if (listings.length !== DESOUQ.staleListings.length || unflagged.length) {
          throw new Error(`stale sample listings not flagged: ${JSON.stringify(unflagged)} (${listings.length} of ${DESOUQ.staleListings.length} found)`);
        }
        const { taskTargets } = await gql(`{ taskTargets(filter: { targetListingId: { in: ${JSON.stringify(DESOUQ.staleListings)} } }, first: 200) { edges { node { targetListingId } } } }`);
        const withTask = new Set(taskTargets.edges.map((e) => e.node.targetListingId));
        const noTask = listings.filter((l) => !withTask.has(l.id)).map((l) => l.name);
        if (noTask.length) throw new Error(`stale sample listings with no call task: ${noTask.join(', ')}`);
      },
    },
    {
      name: 'desouq-auto-match',
      async run() {
        await runJob('match-nightly');
        const wishes = [...DESOUQ.matchingWishes, ...DESOUQ.unmatchedWishes];
        const { matches } = await gql(`{ matches(filter: { wishId: { in: ${JSON.stringify(wishes)} } }, first: 200) { totalCount edges { node { wishId } } } }`);
        const per = new Map(wishes.map((w) => [w, 0]));
        for (const { node } of matches.edges) per.set(node.wishId, per.get(node.wishId) + 1);
        const missing = DESOUQ.matchingWishes.filter((w) => per.get(w) === 0);
        const wrong = DESOUQ.unmatchedWishes.filter((w) => per.get(w) > 0);
        if (missing.length || wrong.length) throw new Error(`wishes with no match: ${missing.join(', ') || 'none'}; wishes that should match nothing but do: ${wrong.join(', ') || 'none'}`);
        console.log(`     ${matches.totalCount} matches for the sample's ${DESOUQ.matchingWishes.length} matching wishes`);
      },
    },
    {
      name: 'desouq-brokers',
      async run() {
        await runJob('broker-nightly');
        const brokers = await live('people', DESOUQ.brokers, 'id brokerLikelihood propertiesSeen');
        const notHigh = brokers.filter((b) => b.brokerLikelihood !== 'HIGH');
        if (brokers.length !== DESOUQ.brokers.length || notHigh.length) throw new Error(`sample brokers not HIGH: ${JSON.stringify(notHigh)}`);
      },
    },
    {
      name: 'desouq-in-app',
      async run({ page }) {
        // The climbing house: its page opens and shows its name after a reload, from the server.
        const [property] = await live('properties', [DESOUQ.climbProperty], 'id name');
        await page.goto(`${FRONT}/object/property/${property.id}`);
        await page.reload();
        await page.getByText(property.name, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
        await shot(page, 'desouq-climb-property');
      },
    },
  ];
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = {
  name: 'desouq-sample',
  order: 230,
  steps: desouqSampleSteps,
  scope: [{ glob: 'alameen/dev/desouq-sample.mjs', why: 'the sample these steps load and check' }],
};
