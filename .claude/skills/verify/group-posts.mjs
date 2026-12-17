// Steps for the Facebook groups (features/group-posts.md, B15 #77): the invented test set goes in through POST
// /s/group-posts twice (the second creates nothing), group-sort sorts it with the local rules, the land request
// becomes a Wish with no buyer and a nudge with a draft on اليوم, the broker request gets the BROKER draft with the
// WhatsApp link, every listing becomes a Sighting with no poster (a same-text repost in another group is the same
// Sighting), match-recent matches a probe buyer's wish to one, two broker posts by one poster make one Office that
// office-nightly counts and whose request, once the office is blocked, gets no nudge, and رديت closes a nudge. Post ids carry the run's
// stamp; a Sighting's id comes from the post's text, so cleanup destroys every row the steps made (a trashed row
// would still hold its id) and puts the app variables back.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { OURS, workspaceApi } from './api.mjs';
import { decisionRow, expectDecision, openToday } from './today.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '../../../packages/twenty-apps/alameen');
const TEST_POSTS = JSON.parse(readFileSync(join(APP, 'src/groups/test-posts.json'), 'utf8'));
// The test set's "land for 5M in شارع الجيش" request and its "a broker's number" request.
const LAND = '990000000001';
const BROKER = '990000000002';
const WHATSAPP = '01099990077';
const LISTINGS = TEST_POSTS.filter((p) => p.label === 'LISTING');
// The flat for 1.8M in وسط البلد, the one in وسط البلد with no price, and the flat in دسوق with no area of ours.
const FLAT = '990000000019';
// The named office's post and the bare "مكتب عقارات" one.
const BROKER_POSTS = ['990000000033', '990000000035'];
const FLAT_NO_PRICE = '990000000026';
const FLAT_NO_AREA = '990000000029';
const AREA_CENTER = 'a1a00000-0000-4000-8000-000001000001';
const VARIABLES = ['AI_BASE_URL', 'WHATSAPP_NUMBER'];
export const nudgeKey = (postRowId) => `groups.request.nudge.${postRowId}`;

export const groupPostsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql, metadata, route, runJob, removeEventsAbout, queueKeys } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const run = Date.now();
  const link = `https://www.facebook.com/groups/verify-${run}`;
  const otherLink = `${link}-2`;
  const buyer = { first: 'مشتري جروب', last: `تجربة ${run}` };
  const probeWish = `طلب شقة من جروب تجربة ${run}`;
  const postId = (id) => `v${run}-${id}`;
  // Two broker posts by one probe poster (the watcher's per-group member link) make one Office.
  const broker = `9${run}`;
  const brokerPage = `https://www.facebook.com/profile.php?id=${broker}`;
  const authorOf = (id) => (BROKER_POSTS.includes(id) ? { authorLink: `${link}/user/${broker}/` } : {});
  const body = { group: { link, name: `جروب تجربة ${run}` }, posts: TEST_POSTS.map((p) => ({ postId: postId(p.postId), text: p.text, ...authorOf(p.postId) })) };
  const made = { saved: null, sightings: new Set() };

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
    // The worker memoizes the workspace's variables for 10 s.
    await new Promise((resolve) => setTimeout(resolve, 11_000));
  };

  const postOf = async (id) =>
    (await gql(`{ groupPosts(filter: { postId: { eq: ${JSON.stringify(postId(id))} } }) { edges { node {
      id label template draftReply sourceCode topMatches replyStatus sortedBy wishId sightingId officeId } } } }`)).groupPosts.edges[0]?.node ?? null;
  const ourPosts = async () =>
    (await gql(`{ groupPosts(filter: { postId: { startsWith: ${JSON.stringify(`v${run}-`)} } }, first: 200) { edges { node { id wishId groupId sightingId } } } }`)).groupPosts.edges.map((e) => e.node);
  const sightingOf = async (id) =>
    (await gql(`{ sightings(filter: { id: { eq: "${id}" } }) { edges { node { id source posterId propertyId areaId propertyType sizeM2 dealType priceUnit
      locationPrecision contentHash price { amountMicros currencyCode } } } } }`)).sightings.edges[0]?.node ?? null;
  const ids = (rows) => rows.map((row) => row.id);
  const where = async (plural, field, values) =>
    values.length ? ids((await gql(`{ ${plural}(filter: { ${field}: { in: ${JSON.stringify(values)} } }, first: 200) { edges { node { id } } } }`))[plural].edges.map((e) => e.node)) : [];
  const probePeople = async () =>
    ids((await gql(`{ people(filter: { name: { firstName: { eq: ${JSON.stringify(buyer.first)} }, lastName: { eq: ${JSON.stringify(buyer.last)} } } }) { edges { node { id } } } }`)).people.edges.map((e) => e.node));
  const probeWishes = async () => ids((await gql(`{ wishes(filter: { name: { eq: ${JSON.stringify(probeWish)} } }) { edges { node { id } } } }`)).wishes.edges.map((e) => e.node));
  const queue = async () => (await route('/decisions', { limit: 100_000 })).items;
  const probeOffices = async () =>
    (await gql(`{ companies(filter: { facebookPage: { primaryLinkUrl: { eq: ${JSON.stringify(brokerPage)} } } }) { edges { node { id name relationship listingsSeen } } } }`)).companies.edges.map((e) => e.node);

  const removeProbes = async () => {
    const posts = await ourPosts();
    const people = await probePeople();
    const wishes = [...new Set([...posts.flatMap((p) => (p.wishId ? [p.wishId] : [])), ...(await probeWishes())])];
    // Only the Sightings this run's posts link to, only group-sort's (FACEBOOK_GROUP with a دقة المكان), and only
    // ones made during this run: a test text equal to a real group post links to that real Sighting, which stays.
    const linked = [...new Set([...posts.flatMap((p) => (p.sightingId ? [p.sightingId] : [])), ...made.sightings])];
    const sightings = linked.length
      ? ids((await gql(`{ sightings(filter: { id: { in: ${JSON.stringify(linked)} }, source: { eq: FACEBOOK_GROUP }, locationPrecision: { is: NOT_NULL }, createdAt: { gte: "${new Date(run - 60_000).toISOString()}" } }, first: 200) { edges { node { id } } } }`)).sightings.edges.map((e) => e.node))
      : [];
    // The Matches the run's sightings and probe wish brought, whichever wish or buyer they met.
    const matches = [...new Set([...(await where('matches', 'sightingId', sightings)), ...(await where('matches', 'wishId', wishes))])];
    const offices = ids(await probeOffices());
    if (posts.length) await gql(`mutation { deleteDecisionMarks(filter: { name: { in: ${JSON.stringify(posts.map((p) => nudgeKey(p.id)))} } }) { id } }`);
    if (matches.length) await gql(`mutation { destroyMatches(filter: { id: { in: ${JSON.stringify(matches)} } }) { id } }`);
    if (wishes.length) await gql(`mutation { destroyWishAreas(filter: { wishId: { in: ${JSON.stringify(wishes)} } }) { id } }`);
    await removeEventsAbout([...wishes, ...matches, ...sightings, ...people, ...offices]);
    if (posts.length) await gql(`mutation { destroyGroupPosts(filter: { id: { in: ${JSON.stringify(posts.map((p) => p.id))} } }) { id } }`);
    if (sightings.length) await gql(`mutation { destroySightings(filter: { id: { in: ${JSON.stringify(sightings)} } }) { id } }`);
    if (wishes.length) await gql(`mutation { destroyWishes(filter: { id: { in: ${JSON.stringify(wishes)} } }) { id } }`);
    if (people.length) await gql(`mutation { destroyPeople(filter: { id: { in: ${JSON.stringify(people)} } }) { id } }`);
    if (offices.length) await gql(`mutation { destroyCompanies(filter: { id: { in: ${JSON.stringify(offices)} } }) { id } }`);
    made.sightings.clear();
    await gql(`mutation { destroyGroups(filter: { url: { primaryLinkUrl: { in: ${JSON.stringify([link, otherLink])} } } }) { id } }`);
    if (made.saved) await setVariables(Object.fromEntries(VARIABLES.map((key) => [key, made.saved[key] ?? ''])));
    made.saved = null;
  };

  return Object.assign(
    [
      {
        // The whole set in one body makes the group and every post; the same body again makes nothing.
        name: 'group-posts-ingest',
        async run() {
          // Set before the posts go in: the five-minute run may sort them before the next step runs it.
          await setVariables({ AI_BASE_URL: '', WHATSAPP_NUMBER: WHATSAPP });
          const first = await route('/group-posts', body);
          if (first.created !== TEST_POSTS.length || first.skipped !== 0) throw new Error(`the first ingest answered ${JSON.stringify(first)}`);
          const again = await route('/group-posts', body);
          if (again.created !== 0 || again.skipped !== TEST_POSTS.length) throw new Error(`the second ingest answered ${JSON.stringify(again)}`);
          const groups = (await gql(`{ groups(filter: { url: { primaryLinkUrl: { eq: ${JSON.stringify(link)} } } }) { edges { node { id replyMode watched } } } }`)).groups.edges;
          if (groups.length !== 1 || groups[0].node.replyMode !== 'DM_ONLY' || groups[0].node.watched !== true) throw new Error(`the group reads ${JSON.stringify(groups)}`);
          const refused = await route('/group-posts', { group: { link }, posts: [{ postId: 'not an id', text: 'x' }] });
          if (!refused.error) throw new Error(`a bad post id was taken: ${JSON.stringify(refused)}`);
        },
      },
      {
        // With the local rules (no AI_BASE_URL) and a WhatsApp number set (the ingest step set both), group-sort turns the land request into a
        // Wish with no buyer in شارع الجيش, and its nudge is on اليوم with the drafted reply to copy.
        name: 'group-sort-request',
        async run({ page }) {
          const summary = await runJob('group-sort', { limit: 200 });
          // read 0: the scheduled run sorted them first, with the same settings.
          if ((summary.read > 0 && summary.sorter !== 'rules') || summary.failed !== 0) throw new Error(`group-sort answered ${JSON.stringify(summary)}`);
          const land = await postOf(LAND);
          if (land?.label !== 'REQUEST' || !land.wishId || land.replyStatus !== 'OPEN' || land.sortedBy !== 'rules') throw new Error(`the land request reads ${JSON.stringify(land)}`);
          const wish = (await gql(`{ wish(filter: { id: { eq: "${land.wishId}" } }) { buyerId status budgetMax { amountMicros } wishAreas { edges { node { area { name } } } } } }`)).wish;
          if (wish.buyerId !== null || wish.status !== 'ACTIVE' || Number(wish.budgetMax.amountMicros) !== 5e12) throw new Error(`the wish reads ${JSON.stringify(wish)}`);
          if (!wish.wishAreas.edges.some((e) => e.node.area?.name?.startsWith('شارع الجيش'))) throw new Error(`the wish's areas read ${JSON.stringify(wish.wishAreas)}`);
          const item = (await queue()).find((i) => i.key === nudgeKey(land.id));
          if (!item || item.copy !== land.draftReply || !item.line.includes('جروب تجربة')) throw new Error(`the nudge reads ${JSON.stringify(item)}`);
          if (!land.draftReply.includes(`https://wa.me/2${WHATSAPP}?text=`)) throw new Error(`the draft has no WhatsApp link: ${land.draftReply}`);
          const listing = await postOf(TEST_POSTS.find((p) => p.label === 'LISTING').postId);
          if (listing.label !== 'LISTING' || listing.replyStatus !== 'NONE' || listing.wishId) throw new Error(`a listing post reads ${JSON.stringify(listing)}`);
          await openToday(page);
          await expectDecision(page, nudgeKey(land.id), 'the land request in القرارات');
          await shot(page, 'group-request-nudge');
        },
      },
      {
        // Every listing in the set is a Sighting from a جروب فيسبوك with no poster and no Property, with the type, size
        // and price the post gave and its area when the area is one of ours (the dev stack has the two samples), and
        // a repost of one listing's text in another group links to the same Sighting.
        name: 'group-sort-listing',
        async run() {
          const areas = new Map(
            (await gql(`{ areas(first: 200) { edges { node { id name } } } }`)).areas.edges.map((e) => [e.node.name, e.node.id]),
          );
          const seen = new Set();
          for (const listing of LISTINGS) {
            const post = await postOf(listing.postId);
            if (post?.label !== 'LISTING' || !post.sightingId) throw new Error(`listing ${listing.postId} reads ${JSON.stringify(post)}`);
            made.sightings.add(post.sightingId);
            seen.add(post.sightingId);
            const sighting = await sightingOf(post.sightingId);
            const want = listing.offer;
            const areaId = (want.areaName && areas.get(want.areaName)) || null;
            const got = {
              source: sighting?.source,
              posterId: sighting?.posterId,
              propertyId: sighting?.propertyId,
              propertyType: sighting?.propertyType,
              areaId: sighting?.areaId,
              sizeM2: sighting?.sizeM2,
              dealType: sighting?.dealType,
              price: sighting?.price?.amountMicros === null || sighting?.price?.amountMicros === undefined ? null : Number(sighting.price.amountMicros) / 1e6,
              locationPrecision: sighting?.locationPrecision,
            };
            const expected = {
              source: 'FACEBOOK_GROUP',
              posterId: null,
              propertyId: null,
              propertyType: want.propertyType,
              areaId,
              sizeM2: want.sizeM2,
              dealType: want.dealType,
              price: want.price,
              locationPrecision: areaId ? 'AREA' : 'UNKNOWN',
            };
            if (JSON.stringify(got) !== JSON.stringify(expected)) throw new Error(`the sighting of ${listing.postId} reads ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
          }
          if (seen.size !== LISTINGS.length) throw new Error(`${LISTINGS.length} listings made ${seen.size} sightings`);

          const flat = await postOf(FLAT);
          const repost = { group: { link: otherLink, name: `جروب تجربة تاني ${run}` }, posts: [{ postId: postId('repost'), text: `${TEST_POSTS.find((p) => p.postId === FLAT).text}  ` }] };
          const sent = await route('/group-posts', repost);
          if (sent.created !== 1) throw new Error(`the repost answered ${JSON.stringify(sent)}`);
          const summary = await runJob('group-sort', { limit: 200 });
          if (summary.failed !== 0 || summary.sightings > 0) throw new Error(`group-sort on the repost answered ${JSON.stringify(summary)}`);
          const again = await postOf('repost');
          if (again?.label !== 'LISTING' || again.sightingId !== flat.sightingId) throw new Error(`the repost reads ${JSON.stringify(again)}, expected sighting ${flat.sightingId}`);
          const { contentHash } = await sightingOf(flat.sightingId);
          const same = (await gql(`{ sightings(filter: { contentHash: { eq: ${JSON.stringify(contentHash)} } }) { edges { node { id } } } }`)).sightings.edges;
          if (same.length !== 1) throw new Error(`the flat's text has ${same.length} sightings`);
        },
      },
      {
        // A probe buyer (no phone) wants a flat in وسط البلد up to 2M, cash. match-recent matches the wish to the
        // group's 1.8M flat there (في الميزانية) and its unpriced flat there, and not to the flat in an area that is
        // not ours: a group sighting matches on the type and area its post named.
        name: 'group-listing-match',
        async run() {
          const person = (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(buyer.first)}, lastName: ${JSON.stringify(buyer.last)} },
            buyerStage: QUALIFIED }) { id } }`)).createPerson.id;
          const wish = (await gql(`mutation { createWish(data: { name: ${JSON.stringify(probeWish)}, buyerId: "${person}", dealType: SALE, status: ACTIVE,
            propertyTypes: [APARTMENT], budgetMax: { amountMicros: 2000000000000, currencyCode: "EGP" }, paymentMode: CASH }) { id } }`)).createWish.id;
          await gql(`mutation { createWishArea(data: { wishId: "${wish}", areaId: "${AREA_CENTER}" }) { id } }`);
          const summary = await runJob('match-recent', {});
          if (!summary || summary.created === undefined) throw new Error(`match-recent returned ${JSON.stringify(summary)}`);
          const matches = (await gql(`{ matches(filter: { wishId: { eq: "${wish}" } }, first: 200) { edges { node { sightingId fit buyerId } } } }`)).matches.edges.map((e) => e.node);
          const fitOf = async (id) => {
            const { sightingId } = await postOf(id);
            return matches.find((m) => m.sightingId === sightingId);
          };
          const [flat, unpriced, elsewhere] = [await fitOf(FLAT), await fitOf(FLAT_NO_PRICE), await fitOf(FLAT_NO_AREA)];
          if (flat?.fit !== 'EXACT' || flat.buyerId !== person) throw new Error(`the 1.8M flat matched ${JSON.stringify(flat)}; the wish's matches: ${JSON.stringify(matches)}`);
          if (unpriced?.fit !== 'PRICE_UNKNOWN') throw new Error(`the unpriced flat matched ${JSON.stringify(unpriced)}`);
          if (elsewhere) throw new Error(`the flat with no area of ours matched ${JSON.stringify(elsewhere)}`);
        },
      },
      {
        // The "a broker's number" request gets the broker template, its code in the wa.me link, and no wish.
        name: 'group-sort-broker',
        async run() {
          const broker = await postOf(BROKER);
          if (broker?.template !== 'BROKER' || broker.wishId) throw new Error(`the broker request reads ${JSON.stringify(broker)}`);
          const want = `https://wa.me/2${WHATSAPP}?text=${encodeURIComponent(`كود ${broker.sourceCode}`)}`;
          if (!/^G-[0-9A-F]{8}$/.test(broker.sourceCode) || !broker.draftReply.includes(want)) throw new Error(`the broker draft reads ${broker.draftReply}`);
        },
      },
      {
        // The poster of two broker posts is one Office, named for the office the first post names, with both posts
        // linked; the broker post with no poster's link makes none. office-nightly counts the office's posts, and
        // once the office is محظور its request gets no nudge. The office's tab lists its posts.
        name: 'group-sort-office',
        async run({ page }) {
          const offices = await probeOffices();
          if (offices.length !== 1 || offices[0].name !== 'مكتب البيت السعيد للتسويق العقاري' || offices[0].relationship !== 'NONE') throw new Error(`the broker's offices read ${JSON.stringify(offices)}`);
          const office = offices[0].id;
          for (const id of BROKER_POSTS) {
            const post = await postOf(id);
            if (post?.label !== 'BROKER' || post.officeId !== office) throw new Error(`broker post ${id} reads ${JSON.stringify(post)}`);
          }
          const other = await postOf(TEST_POSTS.find((p) => p.label === 'BROKER' && !BROKER_POSTS.includes(p.postId)).postId);
          if (other?.label !== 'BROKER' || other.officeId) throw new Error(`a broker post with no poster reads ${JSON.stringify(other)}`);

          await gql(`mutation { updateCompany(id: "${office}", data: { relationship: BLOCKED }) { id } }`);
          const request = { group: { link, name: `جروب تجربة ${run}` }, posts: [{ postId: postId('office-request'), text: 'مطلوب شقة في شارع الجيش بـ ٢ مليون', authorLink: `${link}/user/${broker}` }] };
          if ((await route('/group-posts', request)).created !== 1) throw new Error('the blocked office\'s request was not taken in');
          const summary = await runJob('group-sort', { limit: 200 });
          if (summary.failed !== 0 || summary.offices > 0) throw new Error(`group-sort on the blocked office's request answered ${JSON.stringify(summary)}`);
          const asked = await postOf('office-request');
          if (asked?.label !== 'REQUEST' || asked.officeId !== office || asked.replyStatus !== 'NONE') throw new Error(`the blocked office's request reads ${JSON.stringify(asked)}`);
          if ((await queueKeys()).includes(nudgeKey(asked.id))) throw new Error('the blocked office\'s request is on اليوم');

          const nightly = await runJob('office-nightly', { now: new Date().toISOString() });
          if (!nightly?.read?.groupPosts) throw new Error(`office-nightly returned ${JSON.stringify(nightly)}`);
          const [counted] = await probeOffices();
          if (counted.listingsSeen !== 3) throw new Error(`the office counts ${counted.listingsSeen} posts, expected 3 (two broker posts and the request)`);

          await page.goto(`${FRONT}/object/company/${office}`);
          await page.getByText('بوستاته في الجروبات').first().waitFor({ timeout: 20_000 });
          // A request's row shows its wish line, not the post's text.
          await page.getByText(/شقة في شارع الجيش/).first().waitFor({ timeout: 20_000 });
          await shot(page, 'group-broker-office');
        },
      },
      {
        // رديت on the land nudge marks the post اترد and takes it off the queue; a second approve finds it settled.
        name: 'group-nudge-replied',
        async run({ page }) {
          const land = await postOf(LAND);
          const item = (await queue()).find((i) => i.key === nudgeKey(land.id));
          const answer = await route('/decisions/act', { key: item.key, action: 'approve', version: item.version });
          if (answer.ok !== true) throw new Error(`رديت answered ${JSON.stringify(answer)}`);
          if ((await postOf(LAND)).replyStatus !== 'REPLIED') throw new Error('the post is not marked اترد');
          if ((await queueKeys()).includes(item.key)) throw new Error('the replied request is still in the queue');
          const second = await route('/decisions/act', { key: item.key, action: 'approve', version: item.version });
          if (second.ok !== false) throw new Error(`a second رديت answered ${JSON.stringify(second)}`);
          await openToday(page);
          if (await decisionRow(page, item.key).count()) throw new Error('the replied request still shows on اليوم');
        },
      },
      {
        name: 'cleanup-group-posts',
        async run() {
          await removeProbes();
          if ((await ourPosts()).length) throw new Error('probe group posts are left after cleanup');
        },
      },
    ],
    { cleanup: removeProbes },
  );
};

// Registers this module's steps with verify.mjs (groups.mjs). After posts (170): both use اليوم.
export const group = {
  name: 'group-posts',
  order: 175,
  steps: groupPostsSteps,
  scope: [
    { glob: 'packages/twenty-apps/alameen/src/groups/**', why: 'the sorter, ingest and group-sort' },
    { glob: 'packages/twenty-apps/alameen/src/command-center/groups/**', why: 'the request nudge' },
    { glob: 'packages/twenty-apps/alameen/src/objects/{group,group-post}.object.ts', why: 'the group objects' },
    { glob: 'packages/twenty-apps/alameen/src/{indexes,page-layouts,views,navigation-menu-items,fields,logic-functions}/{group,group-*,groups}*.ts', why: 'the group objects\' indexes, pages, views, menu and functions' },
    { glob: 'packages/twenty-apps/alameen/src/fields/group-posts-on-wish.field.ts', why: 'a wish\'s group posts' },
    { glob: 'packages/twenty-apps/alameen/src/fields/{group-posts-on-sighting,sighting-*,sightings-on-area}.field.ts', why: 'a listing post\'s Sighting fields' },
    { glob: 'packages/twenty-apps/alameen/src/jobs/match-run.ts', why: 'a group sighting matched to a wish' },
    { glob: 'packages/twenty-apps/alameen/src/jobs/office{,-run}.ts', why: 'a broker office\'s group posts counted' },
    { glob: 'packages/twenty-apps/alameen/src/{fields/group-posts-on-company,fields/office-*,views/group-posts-of-office,page-layouts/office-tab}*.ts', why: 'a broker post\'s Office' },
  ],
};
