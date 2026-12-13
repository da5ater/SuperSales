// Steps for the Facebook groups (features/group-posts.md, B15 #77): the invented test set goes in through POST
// /s/group-posts twice (the second creates nothing), group-sort sorts it with the local rules, the land request
// becomes a Wish with no buyer and a nudge with a draft on اليوم, the broker request gets the BROKER draft with the
// WhatsApp link, and رديت closes a nudge. Post ids carry the run's stamp; cleanup destroys every row the steps made
// (a trashed row would still hold its id) and puts the app variables back.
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
const VARIABLES = ['AI_BASE_URL', 'WHATSAPP_NUMBER'];
export const nudgeKey = (postRowId) => `groups.request.nudge.${postRowId}`;

export const groupPostsSteps = ({ SERVER, DEV, shot }) => {
  const { graphql, metadata, route, runJob, removeEventsAbout, queueKeys } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const run = Date.now();
  const link = `https://www.facebook.com/groups/verify-${run}`;
  const postId = (id) => `v${run}-${id}`;
  const body = { group: { link, name: `جروب تجربة ${run}` }, posts: TEST_POSTS.map((p) => ({ postId: postId(p.postId), text: p.text })) };
  const made = { saved: null };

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
      id label template draftReply sourceCode topMatches replyStatus sortedBy wishId } } } }`)).groupPosts.edges[0]?.node ?? null;
  const ourPosts = async () =>
    (await gql(`{ groupPosts(filter: { postId: { startsWith: ${JSON.stringify(`v${run}-`)} } }, first: 200) { edges { node { id wishId groupId } } } }`)).groupPosts.edges.map((e) => e.node);
  const queue = async () => (await route('/decisions', { limit: 100_000 })).items;

  const removeProbes = async () => {
    const posts = await ourPosts();
    const wishes = [...new Set(posts.flatMap((p) => (p.wishId ? [p.wishId] : [])))];
    if (posts.length) await gql(`mutation { deleteDecisionMarks(filter: { name: { in: ${JSON.stringify(posts.map((p) => nudgeKey(p.id)))} } }) { id } }`);
    if (wishes.length) {
      await gql(`mutation { destroyWishAreas(filter: { wishId: { in: ${JSON.stringify(wishes)} } }) { id } }`);
      await removeEventsAbout(wishes);
    }
    if (posts.length) await gql(`mutation { destroyGroupPosts(filter: { id: { in: ${JSON.stringify(posts.map((p) => p.id))} } }) { id } }`);
    if (wishes.length) await gql(`mutation { destroyWishes(filter: { id: { in: ${JSON.stringify(wishes)} } }) { id } }`);
    await gql(`mutation { destroyGroups(filter: { url: { primaryLinkUrl: { eq: ${JSON.stringify(link)} } } }) { id } }`);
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
  ],
};
