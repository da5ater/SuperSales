// node .claude/skills/verify/deals-load.mjs create|run|remove: 1,000 probe deals with 3 payments each in our
// workspace, every deal a different sold price so each deal-money write is its own request (the worst case);
// `run` runs deal-money once and prints its summary and wall time; `remove` destroys the probes.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { OURS, workspaceApi } from './api.mjs';

const DEV = join(dirname(fileURLToPath(import.meta.url)), '../../../alameen/dev');
const env = Object.fromEntries(readFileSync(join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split('=')));
const { graphql, runJob } = workspaceApi({ SERVER: `http://localhost:${env.SERVER_PORT}`, DEV });
const PREFIX = 'صفقة قياس';
const N = 1000;
const money = (n) => `{ amountMicros: ${n * 1e6}, currencyCode: "EGP" }`;
const ANY = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';

const ids = async (plural, filter) => {
  const out = [];
  for (let after = null, more = true; more; ) {
    const r = (await graphql(OURS, `query($after: String) { ${plural}(first: 200, after: $after, filter: { ${filter}, ${ANY} }) { edges { node { id } } pageInfo { hasNextPage endCursor } } }`, { after }))[plural];
    out.push(...r.edges.map((e) => e.node.id));
    [after, more] = [r.pageInfo.endCursor, r.pageInfo.hasNextPage];
  }
  return out;
};

const cmd = process.argv[2];
if (cmd === 'create') {
  const dealIds = [];
  for (let start = 0; start < N; start += 200) {
    const rows = Array.from({ length: 200 }, (_, k) => start + k).map((i) => `{ name: "${PREFIX} ${i}", stage: CLOSED, soldPrice: ${money(1_000_000 + i * 1000)} }`);
    dealIds.push(...(await graphql(OURS, `mutation { createDeals(data: [${rows.join(',')}]) { id } }`)).createDeals.map((d) => d.id));
  }
  const payments = dealIds.flatMap((id, i) => [
    `{ name: "${PREFIX} ${i} أ", dealId: "${id}", purpose: BUYER_COMMISSION, amount: ${money(1000 + i)} }`,
    `{ name: "${PREFIX} ${i} ب", dealId: "${id}", purpose: SELLER_COMMISSION, amount: ${money(2000 + i)} }`,
    `{ name: "${PREFIX} ${i} ع", dealId: "${id}", purpose: DEPOSIT, amount: ${money(50_000)} }`,
  ]);
  for (let start = 0; start < payments.length; start += 200) {
    await graphql(OURS, `mutation { createDealPayments(data: [${payments.slice(start, start + 200).join(',')}]) { id } }`);
  }
  console.log(`created ${dealIds.length} deals, ${payments.length} payments`);
} else if (cmd === 'run') {
  const t0 = Date.now();
  await runJob('deal-money');
  console.log(`wall ${Date.now() - t0} ms`);
} else if (cmd === 'remove') {
  const paymentIds = await ids('dealPayments', `name: { like: "${PREFIX} %" }`);
  const dealIds = await ids('deals', `name: { like: "${PREFIX} %" }`);
  for (const [Plural, list] of [['DealPayments', paymentIds], ['Deals', dealIds]]) {
    for (let start = 0; start < list.length; start += 200) {
      const chunk = JSON.stringify(list.slice(start, start + 200));
      await graphql(OURS, `mutation { delete${Plural}(filter: { id: { in: ${chunk} } }) { id } }`);
      await graphql(OURS, `mutation { destroy${Plural}(filter: { id: { in: ${chunk} }, ${ANY} }) { id } }`);
    }
  }
  console.log(`removed ${dealIds.length} deals, ${paymentIds.length} payments`);
}
