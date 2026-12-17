// Steps for the team's roles (features/roles.md, #82, #117): the agent (مندوب), the outside agent (وسيط من برّه)
// and Dad (شريك) each signed in in their own browser context, what their menu, record pages, the record API and
// the app's routes give them. A state is proved after a reload or by the server's own answer, never by what the
// client cache shows.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, untilServer, workspaceApi } from './api.mjs';

const DAY = 86_400_000;
const egp = (amount) => `{ amountMicros: ${amount * 1e6}, currencyCode: "EGP" }`;
// The sample of alameen/dev/seed.mjs: id(3, 1) the flat listing, id(13, 1) the closed land deal.
const SAMPLE_LISTING = 'a1a00000-0000-4000-8000-000003000001';
const SAMPLE_DEAL = 'a1a00000-0000-4000-8000-000013000001';
const BOTTOM_PRICE = 'أقل سعر';
// A bottom price no other step writes, set on the sample listing for these steps and put back by the cleanup: a
// restricted field shows as an empty locked row, so the check is that this value never reaches the agent.
const PROBE_BOTTOM_PRICE = 7_654_321;
const PROBE_TEXTS = ['7,654,321', '7.65', '٧٬٦٥٤٬٣٢١'];
// Queue keys, as today.mjs builds them (not imported: that would tie its groups to this one, scope.test.mjs).
const followUpKey = (personId) => `crm.followUp.due.${personId}`;
const matchKey = (matchId) => `crm.match.new.${matchId}`;

export const rolesSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, route, removeEventsAbout, signIn } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const accounts = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours;
  const made = { people: [], sightings: [], matches: [], attachments: [], bottomPrice: undefined };
  const contexts = {};

  // A second signed-in user in a browser context of its own. Signed in means the password field is gone and the
  // menu shows اليوم, which renders only in the signed-in shell (the app's own label, the same in both languages:
  // Dad's Twenty is Arabic).
  const pageOf = async (page, account) => {
    if (contexts[account]) return contexts[account].page;
    const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } });
    const other = await context.newPage();
    other.setDefaultTimeout(20000);
    contexts[account] = { context, page: other };
    await other.goto(`${FRONT}/welcome?locale=en`);
    const email = other.getByPlaceholder('Email');
    const viaEmail = other.getByRole('button', { name: 'Continue with Email' });
    await email.or(viaEmail).first().waitFor();
    if (await viaEmail.isVisible()) await viaEmail.click();
    await email.fill(accounts[account].email);
    await other.getByRole('button', { name: 'Continue', exact: true }).click();
    await other.getByPlaceholder('Password').fill(accounts[account].password);
    await other.getByRole('button', { name: 'Sign in' }).click();
    try { await other.getByPlaceholder('Password').waitFor({ state: 'hidden', timeout: 15000 }); }
    catch { throw new Error(`${accounts[account].email} did not sign in (is the account seeded? alameen/dev/seed.mjs)`); }
    await signedIn(other);
    return other;
  };
  const signedIn = (other) => other.getByText('اليوم', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 });
  const closeContexts = async () => {
    for (const account of Object.keys(contexts)) {
      await contexts[account].context.close().catch(() => {});
      delete contexts[account];
    }
  };

  // GraphQL as a member, answering errors too: a refused read is what the steps look for.
  const asMember = async (account, query) => {
    const res = await fetch(`${SERVER}/graphql`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await signIn(account)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    return res.json();
  };
  // Refused (an error) or answered with nothing in it: never a value. The same query must work for the verify login
  // (an Admin), so a refusal is the role's and not a mistyped query.
  const expectNoValue = async (account, query, what, pick) => {
    const admin = await asMember('verify', query);
    if (admin.errors?.length) throw new Error(`${what}: the query fails for the Admin too: ${admin.errors.map((e) => e.message).join(' | ')}`);
    const body = await asMember(account, query);
    if (body.errors?.length) return;
    const value = pick(body.data);
    if (value !== null && value !== undefined && !(Array.isArray(value) && value.length === 0)) throw new Error(`${what}: answered ${JSON.stringify(value).slice(0, 200)}`);
  };

  // Refused with an error for the role while the Admin gets an answer: an empty answer could still be an oracle.
  const expectRefused = async (account, query, what) => {
    const admin = await asMember('verify', query);
    if (admin.errors?.length) throw new Error(`${what}: the query fails for the Admin too: ${admin.errors.map((e) => e.message).join(' | ')}`);
    const body = await asMember(account, query);
    if (!body.errors?.length) throw new Error(`${what}: answered ${JSON.stringify(body.data).slice(0, 200)}`);
  };

  const menuItem = (page, label) => page.getByText(label, { exact: true });

  const removeProbes = async () => {
    const remove = async (plural, ids) => {
      if (ids.length) await gql(`mutation { delete${plural}(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
    };
    await remove('Attachments', made.attachments);
    await remove('Matches', made.matches);
    await remove('Sightings', made.sightings);
    await remove('People', made.people);
    await removeEventsAbout([...made.people, ...made.sightings, ...made.matches]);
    if (made.bottomPrice !== undefined) {
      const original = made.bottomPrice;
      await gql(`mutation { updateListing(id: "${SAMPLE_LISTING}", data: { bottomPrice: ${original ? `{ amountMicros: ${original.amountMicros}, currencyCode: "${original.currencyCode}" }` : '{ amountMicros: null, currencyCode: "EGP" }'} }) { id } }`);
      made.bottomPrice = undefined;
    }
    await closeContexts();
  };

  // Puts the probe bottom price on the sample listing once per run; removeProbes puts the old value back.
  const setProbeBottomPrice = async () => {
    if (made.bottomPrice !== undefined) return;
    const { listings } = await gql(`{ listings(filter: { id: { eq: "${SAMPLE_LISTING}" } }) { edges { node { bottomPrice { amountMicros currencyCode } } } } }`);
    const original = listings.edges[0]?.node.bottomPrice;
    made.bottomPrice = original?.amountMicros ? original : null;
    await gql(`mutation { updateListing(id: "${SAMPLE_LISTING}", data: { bottomPrice: ${egp(PROBE_BOTTOM_PRICE)} }) { id } }`);
  };
  // The sample listing's owner as the Admin reads them: a name and a phone that must never reach an outsider.
  const sampleOwner = async () => {
    const { listings } = await gql(`{ listings(filter: { id: { eq: "${SAMPLE_LISTING}" } }) { edges { node { owner { id name { firstName lastName } phones { primaryPhoneNumber } } } } } }`);
    const owner = listings.edges[0]?.node.owner;
    if (!owner?.phones?.primaryPhoneNumber) throw new Error(`the sample listing has no owner with a phone: ${JSON.stringify(owner)}`);
    return { id: owner.id, name: `${owner.name.firstName} ${owner.name.lastName}`.trim(), phone: owner.phones.primaryPhoneNumber.replace(/\D/g, '') };
  };
  // The sample listing's property; Twenty refuses a filter on properties by their listings (one-to-many).
  const sampleProperty = async () => {
    const { listings } = await gql(`{ listings(filter: { id: { eq: "${SAMPLE_LISTING}" } }) { edges { node { property { id name } } } } }`);
    const property = listings.edges[0]?.node.property;
    if (!property) throw new Error('the sample listing has no property');
    return property;
  };
  const compact = (text) => text.replace(/[\s\u200e\u200f\u2066-\u2069-]/g, '');

  const steps = [
    {
      name: 'roles-agent-menu',
      async run({ page }) {
        const agent = await pageOf(page, 'agent');
        await agent.reload();
        await signedIn(agent);
        for (const label of ['العروض', 'الناس', 'المعاينات', 'المكالمات']) {
          try { await menuItem(agent, label).first().waitFor({ state: 'visible', timeout: 15000 }); }
          catch { throw new Error(`the agent's menu does not show ${label}`); }
        }
        for (const label of ['الصفقات', 'الظهورات']) {
          if (await menuItem(agent, label).filter({ visible: true }).count()) throw new Error(`the agent's menu shows ${label} after a reload`);
        }
        await shot(agent, 'roles-agent-menu');
      },
    },
    {
      name: 'roles-agent-no-bottom-price',
      async run({ page }) {
        await setProbeBottomPrice();
        const agent = await pageOf(page, 'agent');
        await agent.goto(`${FRONT}/object/listing/${SAMPLE_LISTING}`);
        await agent.reload();
        await agent.getByText('بيع شقة وسط البلد (عينة)').first().waitFor({ state: 'visible' });
        await agent.getByText('السعر المطلوب').first().waitFor({ state: 'visible' });
        const text = await agent.locator('body').innerText();
        const leaked = PROBE_TEXTS.find((probe) => text.includes(probe));
        if (leaked) throw new Error(`the listing page shows the bottom price (${leaked}) to the agent`);
        await shot(agent, 'roles-agent-listing');
        await menuItem(agent, 'العروض').first().click();
        await agent.waitForURL(/\/objects\/listings/);
        await agent.reload();
        await agent.getByText('بيع شقة وسط البلد (عينة)').first().waitFor({ state: 'visible' });
        if (await agent.getByText(BOTTOM_PRICE, { exact: true }).filter({ visible: true }).count()) throw new Error(`the listings table shows ${BOTTOM_PRICE} to the agent`);
        await shot(agent, 'roles-agent-listings');
      },
    },
    {
      // The record API applies the role whatever the screen: a select, a filter and a sort on the bottom price, the
      // deals behind a listing and the deals themselves are refused or empty.
      name: 'roles-agent-api',
      async run() {
        const one = `filter: { id: { eq: "${SAMPLE_LISTING}" } }`;
        const node = (data) => data?.listings?.edges?.[0]?.node;
        // The agent reads the listing itself.
        const own = await asMember('agent', `{ listings(${one}) { edges { node { id askingPrice { amountMicros } } } } }`);
        if (own.errors?.length || !node(own.data)) throw new Error(`the agent cannot read the sample listing: ${JSON.stringify(own.errors ?? own.data).slice(0, 300)}`);
        await expectNoValue('agent', `{ listings(${one}) { edges { node { id bottomPrice { amountMicros } } } } }`, 'select bottomPrice', (d) => node(d)?.bottomPrice?.amountMicros);
        // #187: a filter answered on a hidden field is an oracle (repeat with another N and the value narrows down).
        await expectRefused('agent', `{ listings(filter: { bottomPrice: { amountMicros: { gte: 0 } } }) { edges { node { id } } } }`, 'filter on bottomPrice');
        await expectRefused('agent', `{ listings(filter: { or: [{ id: { eq: "${SAMPLE_LISTING}" } }, { not: { bottomPrice: { amountMicros: { lt: 1 } } } }] }) { edges { node { id } } } }`, 'filter on bottomPrice inside or/not');
        // #214: a filter through a relation into an object he can't read (a match's sighting) answers about that object.
        await expectRefused('agent', `{ matches(filter: { sighting: { price: { amountMicros: { gte: 0 } } } }) { edges { node { id } } } }`, 'filter through match.sighting');
        await expectRefused('agent', `{ matches(filter: { not: { sighting: { name: { like: "%" } } } }) { edges { node { id } } } }`, 'filter through match.sighting inside not');
        // #214: counts over the history text are an oracle on it too, for every role-checked caller.
        const historyCounts = await asMember('agent', `{ timelineActivities { countUniqueValuesProperties countNotEmptyProperties } }`);
        if (!historyCounts.errors?.length) throw new Error(`counts over the history text: answered ${JSON.stringify(historyCounts.data).slice(0, 200)}`);
        // #187: the record history keeps each change's before and after. The previous step wrote the probe bottom
        // price, so the Admin sees bottomPrice in a diff; the agent must not, read directly or under the listing.
        const history = `{ timelineActivities(filter: { targetListingId: { eq: "${SAMPLE_LISTING}" } }, first: 50) { edges { node { name properties } } } }`;
        const hasBottomPrice = (data) => JSON.stringify(data ?? {}).includes('"bottomPrice"');
        await untilServer('the bottom price change in the history (Admin)', async () => hasBottomPrice((await asMember('verify', history)).data), (got) => got === true);
        // #214: whose permissions apply comes from the stored row, so a read that leaves out name keeps the Admin's diffs.
        const historyWithoutName = history.replace('node { name properties }', 'node { properties }');
        if (!hasBottomPrice((await asMember('verify', historyWithoutName)).data)) throw new Error('the Admin\'s history read without name lost the bottom price diff');
        for (const [what, query] of [
          ['timelineActivities', history],
          ['listing.timelineActivities', `{ listings(${one}) { edges { node { id timelineActivities(first: 50) { edges { node { name properties } } } } } } }`],
        ]) {
          const body = await asMember('agent', query);
          if (body.errors?.length) throw new Error(`${what}: the agent cannot read the history: ${body.errors.map((e) => e.message).join(' | ')}`);
          if (hasBottomPrice(body.data)) throw new Error(`${what}: the agent's history shows bottomPrice`);
        }
        // The history's text is refused for every role-checked caller, the Admin too: it holds every object's diffs.
        const textFilter = await asMember('agent', `{ timelineActivities(filter: { properties: { like: "%bottomPrice%" } }) { edges { node { id } } } }`);
        if (!textFilter.errors?.length) throw new Error(`filter on the history text: answered ${JSON.stringify(textFilter.data).slice(0, 200)}`);
        // Nobody rewrites or deletes the history through the API; a write's answer would carry the raw diff.
        const { timelineActivities } = await gql(`{ timelineActivities(filter: { targetListingId: { eq: "${SAMPLE_LISTING}" } }, first: 1) { edges { node { id name } } } }`);
        const row = timelineActivities.edges[0]?.node;
        if (!row) throw new Error('the sample listing has no history row to try a write on');
        for (const [what, mutation] of [
          ['update a history row', `mutation { updateTimelineActivity(id: "${row.id}", data: { name: ${JSON.stringify(row.name)} }) { id properties } }`],
          ['delete a history row', `mutation { deleteTimelineActivity(id: "${row.id}") { id properties } }`],
        ]) {
          const body = await asMember('agent', mutation);
          if (!body.errors?.length) throw new Error(`${what}: answered ${JSON.stringify(body.data).slice(0, 200)}`);
        }
        await expectNoValue('agent', `{ listings(orderBy: [{ bottomPrice: { amountMicros: AscNullsLast } }]) { edges { node { id } } } }`, 'sort on bottomPrice', (d) => d?.listings?.edges);
        await expectNoValue('agent', `{ listings(${one}) { edges { node { id netPriceToSeller { amountMicros } } } } }`, 'select netPriceToSeller', (d) => node(d)?.netPriceToSeller?.amountMicros);
        await expectNoValue('agent', `{ listings(${one}) { edges { node { id deals { edges { node { id soldPrice { amountMicros } } } } } } } }`, 'listing.deals', (d) => node(d)?.deals?.edges);
        await expectNoValue('agent', `{ deals { edges { node { id soldPrice { amountMicros } } } } }`, 'deals', (d) => d?.deals?.edges);
        await expectNoValue('agent', `{ dealPayments { edges { node { id amount { amountMicros } } } } }`, 'deal payments', (d) => d?.dealPayments?.edges);
        await expectNoValue('agent', `{ sightings { edges { node { id price { amountMicros } } } } }`, 'sightings', (d) => d?.sightings?.edges);
        await expectNoValue('agent', `{ opsEvents { edges { node { id } } } }`, 'events', (d) => d?.opsEvents?.edges);
      },
    },
    {
      // #214: files, note and task links and the record history are Twenty system objects, once read in full by every
      // role; each row now follows the record it belongs to. A probe file on the sample deal (he can't read deals) and
      // one on the sample listing (he can), then the deal's history and a global search.
      name: 'roles-agent-linked-rows',
      async run() {
        const create = async (target) => (await gql(`mutation { createAttachment(data: {
          name: ${JSON.stringify(`ملف صلاحيات تجربة ${run} ${target}`)}, ${target}: "${target === 'targetDealId' ? SAMPLE_DEAL : SAMPLE_LISTING}" }) { id } }`)).createAttachment.id;
        const onDeal = await create('targetDealId');
        const onListing = await create('targetListingId');
        made.attachments.push(onDeal, onListing);
        const ids = (data) => (data?.attachments?.edges ?? []).map((edge) => edge.node.id);
        const probes = `{ attachments(filter: { id: { in: ${JSON.stringify([onDeal, onListing])} } }) { totalCount edges { node { id name } } } }`;
        const admin = await asMember('verify', probes);
        if (ids(admin.data).length !== 2) throw new Error(`the Admin should read both probe files: ${JSON.stringify(admin).slice(0, 300)}`);
        const agent = await asMember('agent', probes);
        if (agent.errors?.length) throw new Error(`the agent cannot read files at all: ${agent.errors.map((e) => e.message).join(' | ')}`);
        if (JSON.stringify(ids(agent.data)) !== JSON.stringify([onListing]) || agent.data.attachments.totalCount !== 1) {
          throw new Error(`the agent should read only the listing's file: ${JSON.stringify(agent.data).slice(0, 300)}`);
        }
        const underListing = await asMember('agent', `{ listings(filter: { id: { eq: "${SAMPLE_LISTING}" } }) { edges { node { attachments(first: 100) { edges { node { id } } } } } } }`);
        const listingFiles = (underListing.data?.listings?.edges?.[0]?.node.attachments?.edges ?? []).map((edge) => edge.node.id);
        if (!listingFiles.includes(onListing)) throw new Error(`the listing page's files leave out the probe for the agent: ${JSON.stringify(underListing).slice(0, 300)}`);
        // A filter on the deal column is answered as if the deal had no files.
        const byDeal = await asMember('agent', `{ attachments(filter: { targetDealId: { eq: "${SAMPLE_DEAL}" } }) { totalCount } }`);
        if (!byDeal.errors?.length && byDeal.data?.attachments?.totalCount !== 0) throw new Error(`files filtered by the deal: ${JSON.stringify(byDeal.data)}`);
        // He can neither rename nor trash the deal's file.
        await asMember('agent', `mutation { updateAttachment(id: "${onDeal}", data: { name: "renamed by the agent" }) { id } }`);
        await asMember('agent', `mutation { deleteAttachment(id: "${onDeal}") { id } }`);
        const still = (await gql(`{ attachments(filter: { id: { eq: "${onDeal}" } }) { edges { node { name } } } }`)).attachments.edges[0]?.node;
        if (!still || still.name === 'renamed by the agent') throw new Error(`the agent changed the deal's file: ${JSON.stringify(still)}`);

        // The deal's history: the Admin has rows (the seed made the deal), the agent none, counted or listed.
        const dealHistory = `{ timelineActivities(filter: { targetDealId: { eq: "${SAMPLE_DEAL}" } }, first: 50) { totalCount edges { node { id name linkedRecordCachedName } } } }`;
        await untilServer('the sample deal\'s history (Admin)', async () => (await asMember('verify', dealHistory)).data?.timelineActivities?.totalCount ?? 0, (count) => count > 0);
        const agentHistory = await asMember('agent', dealHistory);
        if (agentHistory.errors?.length) throw new Error(`the agent's history read fails: ${agentHistory.errors.map((e) => e.message).join(' | ')}`);
        if (agentHistory.data.timelineActivities.totalCount !== 0) throw new Error(`the agent reads the deal's history: ${JSON.stringify(agentHistory.data).slice(0, 300)}`);

        // Global search: it works for him, finds the sample listing, and never names a record of an object he can't read.
        const search = `{ search(searchInput: "عينة", limit: 50) { edges { node { objectNameSingular recordId label } } } }`;
        const found = async (account) => {
          const body = await asMember(account, search);
          if (body.errors?.length) throw new Error(`search fails for ${account}: ${body.errors.map((e) => e.message).join(' | ')}`);
          return body.data.search.edges.map((edge) => edge.node);
        };
        const adminFound = await found('verify');
        if (!adminFound.some((node) => node.recordId === SAMPLE_DEAL)) throw new Error(`the Admin's search for عينة misses the sample deal: ${JSON.stringify(adminFound).slice(0, 300)}`);
        const agentFound = await found('agent');
        if (!agentFound.some((node) => node.recordId === SAMPLE_LISTING)) throw new Error(`the agent's search for عينة misses the sample listing: ${JSON.stringify(agentFound).slice(0, 300)}`);
        const hidden = agentFound.filter((node) => ['deal', 'dealPayment', 'dealVariable', 'listingShare', 'sighting', 'post', 'postStat', 'opsEvent', 'mediaSend'].includes(node.objectNameSingular));
        if (hidden.length) throw new Error(`the agent's search names records he cannot read: ${JSON.stringify(hidden).slice(0, 300)}`);
      },
    },
    {
      // The routes run with the caller's role; each leaves out what that role can't read instead of failing. A seller probe's
      // follow-up (money from priceWanted, which the agent may not read) and a match on a sighting (which he may not
      // read at all), checked against the verify login (an Admin).
      name: 'roles-agent-routes',
      async run() {
        const tag = `${run}`;
        const at = (days) => new Date(Date.now() - days * DAY).toISOString();
        const seller = (await gql(`mutation { createPerson(data: { name: { firstName: "بايع", lastName: ${JSON.stringify(`صلاحيات تجربة ${tag}`)} },
          sellerStage: CALL, priceWanted: ${egp(2_000_000)}, followUpAt: "${at(1)}" }) { id } }`)).createPerson.id;
        const buyer = (await gql(`mutation { createPerson(data: { name: { firstName: "مشتري", lastName: ${JSON.stringify(`صلاحيات تجربة ${tag}`)} } }) { id } }`)).createPerson.id;
        made.people.push(seller, buyer);
        const sighting = (await gql(`mutation { createSighting(data: { name: ${JSON.stringify(`ظهور صلاحيات تجربة ${tag}`)}, price: ${egp(900_000)} }) { id } }`)).createSighting.id;
        made.sightings.push(sighting);
        const match = (await gql(`mutation { createMatch(data: { name: ${JSON.stringify(`صلاحيات تجربة ${tag}`)}, buyerId: "${buyer}", sightingId: "${sighting}",
          fit: EXACT, status: NEW }) { id } }`)).createMatch.id;
        made.matches.push(match);
        const followUp = followUpKey(seller);
        const hidden = matchKey(match);

        const queue = async (account) => (await route('/decisions', { limit: 100_000 }, account)).items;
        const admin = await queue('verify');
        const agent = await queue('agent');
        const adminFollowUp = admin.find((item) => item.key === followUp);
        if (adminFollowUp?.money?.amount !== 2_000_000) throw new Error(`the Admin's queue should hold the probe follow-up at 2,000,000: ${JSON.stringify(adminFollowUp)}`);
        if (!admin.some((item) => item.key === hidden)) throw new Error('the Admin\'s queue should hold the match on a sighting');
        // A follow-up reads the seller's wanted price, which he may not read, so the whole type stays out of his
        // queue; the stale sample listing's owner call (asking price only) stays in, so his queue is not just empty.
        if (agent.some((item) => item.key === followUp)) throw new Error('the agent\'s queue holds a follow-up, which carries the seller\'s wanted price');
        if (!agent.some((item) => item.key.startsWith('crm.call.'))) throw new Error(`the agent's queue has no owner call: ${agent.map((item) => item.key).join(', ') || 'empty'}`);
        const adminKeys = new Set(admin.map((item) => item.key));
        const extra = agent.filter((item) => !adminKeys.has(item.key)).map((item) => item.key);
        if (extra.length) throw new Error(`the agent's queue holds items the Admin's does not: ${extra.join(', ')}`);
        for (const item of agent) {
          if (item.key === hidden || item.key.startsWith('posts.')) throw new Error(`the agent's queue holds ${item.key}`);
        }

        // A skip is one mark for everyone: he may not hide an item from Mohamed and Dad.
        const call = agent.find((item) => item.key.startsWith('crm.call.'));
        const skipped = await route('/decisions/act', { key: call.key, action: 'skip', version: call.version }, 'agent');
        if (skipped.ok !== false) throw new Error(`the agent skipped ${call.key} for everyone: ${JSON.stringify(skipped)}`);
        if (!(await queue('verify')).some((item) => item.key === call.key)) throw new Error(`${call.key} left the Admin's queue after the agent's refused skip`);
        const refused = await route('/decisions/act', { key: hidden, action: 'approve', version: admin.find((item) => item.key === hidden).version }, 'agent');
        if (refused.ok !== false) throw new Error(`the agent approved a decision he cannot see: ${JSON.stringify(refused)}`);
        const still = (await gql(`{ matches(filter: { id: { eq: "${match}" } }) { edges { node { status } } } }`)).matches.edges[0]?.node.status;
        if (still !== 'NEW') throw new Error(`the match is ${still} after the agent's refused approve`);

        const waiting = await route('/buyers-waiting', { kind: 'listing', recordId: SAMPLE_LISTING }, 'agent');
        if (waiting.ok !== true) throw new Error(`مستنيين ده refuses the agent on a listing he can read: ${JSON.stringify(waiting)}`);
      },
    },
    {
      name: 'roles-agent-no-settings',
      async run({ page }) {
        const agent = await pageOf(page, 'agent');
        // Twenty sends him away from some settings pages and renders others with the settings menu only: either way
        // he never sees the data model or the roles. What each page lists for an Admin must be absent.
        for (const [path, adminOnly] of [['/settings/objects', 'العروض'], ['/settings/roles', 'شريك']]) {
          await agent.goto(`${FRONT}${path}`);
          await agent.reload();
          await agent.getByText('Profile', { exact: true }).first().waitFor({ state: 'visible' });
          if (new URL(agent.url()).pathname.startsWith(path) && (await agent.getByText(adminOnly, { exact: true }).filter({ visible: true }).count())) {
            throw new Error(`the agent sees ${path} (it lists ${adminOnly})`);
          }
        }
        await shot(agent, 'roles-agent-no-settings');
      },
    },
    {
      // #117: an outside agent's login. His menu has the listings and none of our people or deals; the sample
      // listing's page, after a reload, shows its asking price and never the bottom price or the owner.
      name: 'roles-outsider-listing',
      async run({ page }) {
        await setProbeBottomPrice();
        const owner = await sampleOwner();
        const outsider = await pageOf(page, 'outsider');
        await outsider.reload();
        await signedIn(outsider);
        try { await menuItem(outsider, 'العروض').first().waitFor({ state: 'visible', timeout: 15000 }); }
        catch { throw new Error('the outsider\'s menu does not show العروض'); }
        for (const label of ['الناس', 'الصفقات', 'المكالمات', 'المعاينات', 'الظهورات']) {
          if (await menuItem(outsider, label).filter({ visible: true }).count()) throw new Error(`the outsider's menu shows ${label} after a reload`);
        }
        await shot(outsider, 'roles-outsider-menu');
        await outsider.goto(`${FRONT}/object/listing/${SAMPLE_LISTING}`);
        await outsider.reload();
        await outsider.getByText('بيع شقة وسط البلد (عينة)').first().waitFor({ state: 'visible' });
        await outsider.getByText('السعر المطلوب').first().waitFor({ state: 'visible' });
        const text = await outsider.locator('body').innerText();
        const leaked = PROBE_TEXTS.find((probe) => text.includes(probe));
        if (leaked) throw new Error(`the listing page shows the bottom price (${leaked}) to the outsider`);
        if (compact(text).includes(owner.phone)) throw new Error('the listing page shows the owner\'s phone to the outsider');
        if (text.includes(owner.name)) throw new Error(`the listing page shows the owner (${owner.name}) to the outsider`);
        await shot(outsider, 'roles-outsider-listing');
        await menuItem(outsider, 'العروض').first().click();
        await outsider.waitForURL(/\/objects\/listings/);
        await outsider.reload();
        await outsider.getByText('بيع شقة وسط البلد (عينة)').first().waitFor({ state: 'visible' });
        const table = await outsider.locator('body').innerText();
        if (table.includes(BOTTOM_PRICE)) throw new Error(`the listings table shows ${BOTTOM_PRICE} to the outsider`);
        if (compact(table).includes(owner.phone) || table.includes(owner.name)) throw new Error('the listings table shows the owner to the outsider');
        await shot(outsider, 'roles-outsider-listings');
        // The listing's property: where who holds title and the notes live for the team.
        const property = await sampleProperty();
        await outsider.goto(`${FRONT}/object/property/${property.id}`);
        await outsider.reload();
        await outsider.getByText(property.name).first().waitFor({ state: 'visible' });
        const propertyText = await outsider.locator('body').innerText();
        if (compact(propertyText).includes(owner.phone) || propertyText.includes(owner.name)) throw new Error('the property page shows the owner to the outsider');
        await shot(outsider, 'roles-outsider-property');
      },
    },
    {
      // What a CSV export, a shared link or any other client would read: the record API with his token. He reads
      // the listing and its asking price; every read of the owner, the bottom price, the split or a payment is
      // refused or empty, while the same query answers the Admin.
      name: 'roles-outsider-api',
      async run() {
        await setProbeBottomPrice();
        const owner = await sampleOwner();
        const one = `filter: { id: { eq: "${SAMPLE_LISTING}" } }`;
        const node = (data) => data?.listings?.edges?.[0]?.node;
        const own = await asMember('outsider', `{ listings(${one}) { edges { node { id askingPrice { amountMicros } } } } }`);
        if (own.errors?.length || !node(own.data)?.askingPrice) throw new Error(`the outsider cannot read the sample listing: ${JSON.stringify(own.errors ?? own.data).slice(0, 300)}`);
        await expectNoValue('outsider', `{ listings(${one}) { edges { node { id bottomPrice { amountMicros } } } } }`, 'select bottomPrice', (d) => node(d)?.bottomPrice?.amountMicros);
        await expectRefused('outsider', `{ listings(filter: { bottomPrice: { amountMicros: { gte: 0 } } }) { edges { node { id } } } }`, 'filter on bottomPrice');
        await expectNoValue('outsider', `{ listings(orderBy: [{ bottomPrice: { amountMicros: AscNullsLast } }]) { edges { node { id } } } }`, 'sort on bottomPrice', (d) => d?.listings?.edges);
        await expectNoValue('outsider', `{ listings(${one}) { edges { node { id owner { name { firstName } phones { primaryPhoneNumber } } } } } }`, 'listing.owner', (d) => node(d)?.owner);
        // The relation's id column answers unless the relation is hidden: a group by owner would tell which listings one owner holds.
        await expectRefused('outsider', `{ listings(filter: { ownerId: { eq: "${owner.id}" } }) { edges { node { id } } } }`, 'filter on ownerId');
        // Every other field hidden from him, each read the way the Admin reads it.
        const PROPERTY_OF = `filter: { id: { eq: "${(await sampleProperty()).id}" } }`;
        for (const [plural, filter, selection, pick] of [
          ['listings', one, 'ownerId', (n) => n.ownerId],
          ['listings', one, 'sourcedById', (n) => n.sourcedById],
          ['listings', one, 'netPriceToSeller { amountMicros }', (n) => n.netPriceToSeller?.amountMicros],
          ['listings', one, 'priceDropPlan', (n) => n.priceDropPlan],
          ['listings', one, 'askingGapPercent', (n) => n.askingGapPercent],
          ['listings', one, 'feePaperSignedAt', (n) => n.feePaperSignedAt],
          ['properties', PROPERTY_OF, 'titleHolder', (n) => n.titleHolder],
          ['properties', PROPERTY_OF, 'coOwners', (n) => n.coOwners],
          ['properties', PROPERTY_OF, 'ourEstimate { amountMicros }', (n) => n.ourEstimate?.amountMicros],
          ['properties', PROPERTY_OF, 'ourEstimateAt', (n) => n.ourEstimateAt],
          ['properties', PROPERTY_OF, 'marketEstimate { amountMicros }', (n) => n.marketEstimate?.amountMicros],
          ['properties', PROPERTY_OF, 'marketStatus', (n) => n.marketStatus],
          ['areas', '', 'medianPricePerM2 { amountMicros }', (n) => n.medianPricePerM2?.amountMicros],
        ]) {
          await expectNoValue('outsider', `{ ${plural}${filter ? `(${filter})` : ''} { edges { node { id ${selection} } } } }`, `${plural}.${selection}`,
            (d) => d?.[plural]?.edges?.map((edge) => pick(edge.node)).find((value) => value !== null && value !== undefined));
        }
        // The record history keeps each change's before and after: the probe bottom price must not reach him there.
        const history = `{ timelineActivities(filter: { targetListingId: { eq: "${SAMPLE_LISTING}" } }, first: 50) { edges { node { name properties } } } }`;
        await untilServer('the bottom price change in the history (Admin)', async () => JSON.stringify((await asMember('verify', history)).data ?? {}).includes('"bottomPrice"'), (got) => got === true);
        const outsiderHistory = await asMember('outsider', history);
        if (JSON.stringify(outsiderHistory.data ?? {}).includes('"bottomPrice"') || JSON.stringify(outsiderHistory.data ?? {}).includes(owner.id)) {
          throw new Error('the outsider\'s history of the listing shows the bottom price or the owner');
        }
        await expectNoValue('outsider', `{ people { edges { node { id phones { primaryPhoneNumber } } } } }`, 'people', (d) => d?.people?.edges);
        await expectNoValue('outsider', `{ properties(${PROPERTY_OF}) { edges { node { id notes } } } }`, 'property notes', (d) => d?.properties?.edges?.find((e) => e.node.notes)?.node.notes);
        await expectNoValue('outsider', `{ listingShares { edges { node { id sharePercent } } } }`, 'listing shares', (d) => d?.listingShares?.edges);
        await expectNoValue('outsider', `{ deals { edges { node { id soldPrice { amountMicros } } } } }`, 'deals', (d) => d?.deals?.edges);
        await expectNoValue('outsider', `{ dealPayments { edges { node { id amount { amountMicros } } } } }`, 'deal payments', (d) => d?.dealPayments?.edges);
        // A search answers across objects: the owner's phone finds nothing for him.
        const search = await asMember('outsider', `{ search(searchInput: "${owner.phone.slice(-8)}", limit: 20) { edges { node { objectNameSingular recordId } } } }`);
        if (search.data?.search?.edges?.some((edge) => edge.node.objectNameSingular === 'person')) throw new Error('a search by the owner\'s phone finds a person for the outsider');
      },
    },
    {
      // #117: the inside team sees everything. The brother takes شريك (or Admin), never مندوب: Dad's seat reads the
      // owner's phone and the bottom price.
      name: 'roles-brother-sees-both',
      async run() {
        await setProbeBottomPrice();
        const owner = await sampleOwner();
        const body = await asMember('dad', `{ listings(filter: { id: { eq: "${SAMPLE_LISTING}" } }) { edges { node { bottomPrice { amountMicros } owner { phones { primaryPhoneNumber } } } } } }`);
        const node = body.data?.listings?.edges?.[0]?.node;
        if (Number(node?.bottomPrice?.amountMicros) !== PROBE_BOTTOM_PRICE * 1e6) throw new Error(`the شريك seat cannot read the bottom price: ${JSON.stringify(body).slice(0, 300)}`);
        if (node?.owner?.phones?.primaryPhoneNumber?.replace(/\D/g, '') !== owner.phone) throw new Error(`the شريك seat cannot read the owner's phone: ${JSON.stringify(body).slice(0, 300)}`);
      },
    },
    {
      // Dad works deals: الصفقات in his menu, a deal page with its money, and the bottom price on a listing.
      name: 'roles-partner-deals',
      async run({ page }) {
        const dad = await pageOf(page, 'dad');
        await dad.reload();
        await signedIn(dad);
        try { await menuItem(dad, 'الصفقات').first().waitFor({ state: 'visible', timeout: 15000 }); }
        catch { throw new Error('Dad\'s menu does not show الصفقات'); }
        await dad.goto(`${FRONT}/object/deal/${SAMPLE_DEAL}`);
        await dad.reload();
        await dad.getByText('بيع الأرض لهالة (عينة)').first().waitFor({ state: 'visible' });
        await dad.getByText('اتباع بكام', { exact: true }).first().waitFor({ state: 'visible' });
        const deal = await asMember('dad', `{ deals(filter: { id: { eq: "${SAMPLE_DEAL}" } }) { edges { node { soldPrice { amountMicros } } } } }`);
        if (Number(deal.data?.deals?.edges?.[0]?.node.soldPrice?.amountMicros) !== 3_000_000e6) throw new Error(`Dad cannot read the deal's money: ${JSON.stringify(deal).slice(0, 300)}`);
        await shot(dad, 'roles-partner-deal');
        await dad.goto(`${FRONT}/object/listing/${SAMPLE_LISTING}`);
        await dad.reload();
        await dad.getByText(BOTTOM_PRICE, { exact: true }).first().waitFor({ state: 'visible' });
        const floor = await asMember('dad', `{ listings(filter: { id: { eq: "${SAMPLE_LISTING}" } }) { edges { node { bottomPrice { amountMicros } } } } }`);
        if (made.bottomPrice !== undefined && Number(floor.data?.listings?.edges?.[0]?.node.bottomPrice?.amountMicros) !== PROBE_BOTTOM_PRICE * 1e6) {
          throw new Error(`Dad cannot read the bottom price: ${JSON.stringify(floor).slice(0, 300)}`);
        }
        await shot(dad, 'roles-partner-listing');
      },
    },
    {
      name: 'cleanup-roles',
      async run() {
        await removeProbes();
      },
    },
  ];

  return Object.assign(steps, { cleanup: removeProbes });
};

// Registers this module's steps with verify.mjs (groups.mjs). No `scope` of its own: src/roles/** is shared in
// scope-map.mjs, and alameen/dev's accounts and seed have no row, so a change to any of them runs the full pass.
export const group = { name: 'roles', order: 230, steps: rolesSteps };
