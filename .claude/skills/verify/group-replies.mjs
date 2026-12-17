// Steps for the group reply agent in shadow mode (features/group-replies.md, B15 #77 slice 6): request posts from
// the test set go in through /s/group-posts, group-sort drafts their replies, and group-reply decides each once: a
// message in a DM-only group (group-sort gives a متردش group's request no nudge, so the agent never sees it). It
// sends nothing; each would-send waits on اليوم as
// رد الوكيل until صح marks it. The kill switch ردود الجروبات refuses the next run. The checkpoint pause is the
// group-watcher group's step (the watcher is what meets Facebook's checkpoint). Post ids carry the run's stamp;
// cleanup destroys every row the steps made and leaves the switch on.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { OURS, workspaceApi } from './api.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '../../../packages/twenty-apps/alameen');
const REQUESTS = JSON.parse(readFileSync(join(APP, 'src/groups/test-posts.json'), 'utf8')).filter((p) => p.label === 'REQUEST');
// The land request, the "a broker's number" request and four more go to the DM-only group; one to the skipped group.
const DM_POSTS = REQUESTS.slice(0, 6);
const SKIP_POST = REQUESTS[6];
const SWITCH = { module: 'groups', key: 'replies' };
export const checkKey = (postRowId) => `groups.reply.check.${postRowId}`;

const CAIRO = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: 'numeric', hourCycle: 'h23' });
const cairoHour = (date) => Number(CAIRO.format(date));

// The clock the steps hand group-reply: now when Cairo is between 9 and 18 (the steps' runs then end before 21),
// else 9:30 Cairo the next morning, still well inside the agent's 24 hours from the posts' creation.
const replyClock = (now) => {
  if (cairoHour(now) >= 9 && cairoHour(now) < 18) return now;
  let next = new Date(Math.ceil(now.getTime() / 1_800_000) * 1_800_000);
  while (!(cairoHour(next) === 9 && next.getUTCMinutes() === 30)) next = new Date(next.getTime() + 1_800_000);
  return next;
};

export const groupRepliesSteps = ({ SERVER, DEV }) => {
  const { graphql, route, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const run = Date.now();
  const dmLink = `https://www.facebook.com/groups/verify-replies-${run}`;
  const skipLink = `${dmLink}-skip`;
  const postId = (id) => `r${run}-${id}`;
  let clock = replyClock(new Date());

  const ourPosts = async () =>
    (await gql(`{ groupPosts(filter: { postId: { startsWith: ${JSON.stringify(`r${run}-`)} } }, first: 200) { edges { node {
      id postId label template draftReply replyStatus agentAction agentReply agentAt agentMark wishId group { url { primaryLinkUrl } } } } } }`)).groupPosts.edges.map((e) => e.node);
  const repliesSwitch = async () =>
    (await route('/health')).modules.find((m) => m.module === SWITCH.module).switches.find((s) => s.key === SWITCH.key);
  const setReplies = async (off) => {
    const now = await repliesSwitch();
    if (now.off === off) return;
    const answer = await route('/switches/set', { ...SWITCH, off, version: now.version });
    if (!answer.ok) throw new Error(`ردود الجروبات ${off ? 'off' : 'on'}: ${JSON.stringify(answer)}`);
  };
  // One group-reply run on the steps' clock, which moves 25 minutes on (past the longest gap between two sends).
  const replyRun = async () => {
    const summary = await runJob('group-reply', { now: clock.toISOString() });
    clock = new Date(clock.getTime() + 25 * 60_000);
    return summary;
  };

  const remove = async () => {
    const posts = await ourPosts();
    const wishes = [...new Set(posts.flatMap((p) => (p.wishId ? [p.wishId] : [])))];
    const matches = wishes.length
      ? (await gql(`{ matches(filter: { wishId: { in: ${JSON.stringify(wishes)} } }, first: 200) { edges { node { id } } } }`)).matches.edges.map((e) => e.node.id)
      : [];
    const keys = posts.flatMap((p) => [checkKey(p.id), `groups.request.nudge.${p.id}`]);
    if (keys.length) await gql(`mutation { deleteDecisionMarks(filter: { name: { in: ${JSON.stringify(keys)} } }) { id } }`);
    if (matches.length) await gql(`mutation { destroyMatches(filter: { id: { in: ${JSON.stringify(matches)} } }) { id } }`);
    if (wishes.length) await gql(`mutation { destroyWishAreas(filter: { wishId: { in: ${JSON.stringify(wishes)} } }) { id } }`);
    await removeEventsAbout([...wishes, ...matches]);
    if (posts.length) await gql(`mutation { destroyGroupPosts(filter: { id: { in: ${JSON.stringify(posts.map((p) => p.id))} } }) { id } }`);
    if (wishes.length) await gql(`mutation { destroyWishes(filter: { id: { in: ${JSON.stringify(wishes)} } }) { id } }`);
    await gql(`mutation { destroyGroups(filter: { url: { primaryLinkUrl: { in: ${JSON.stringify([dmLink, skipLink])} } } }) { id } }`);
    await setReplies(false);
  };

  return Object.assign(
    [
      {
        // Shadow mode fills the would-send log from the test set: every request in the DM-only group gets a
        // message with its drafted reply (G-code included), the one in the skipped group gets none, each once.
        name: 'group-replies-shadow',
        async run() {
          await setReplies(false);
          const dm = await route('/group-posts', { group: { link: dmLink, name: `ردود تجربة ${run}` }, posts: DM_POSTS.map((p) => ({ postId: postId(p.postId), text: p.text })) });
          const skip = await route('/group-posts', { group: { link: skipLink, name: `ردود متردش ${run}` }, posts: [{ postId: postId(SKIP_POST.postId), text: SKIP_POST.text }] });
          if (dm.created !== DM_POSTS.length || skip.created !== 1) throw new Error(`ingest made ${JSON.stringify({ dm, skip })}`);
          await gql(`mutation { updateGroups(filter: { url: { primaryLinkUrl: { eq: ${JSON.stringify(skipLink)} } } }, data: { replyMode: SKIP }) { id } }`);
          await runJob('group-sort', { limit: 200 });
          const sorted = await ourPosts();
          const isSkip = (p) => p.group.url.primaryLinkUrl === skipLink;
          // A متردش group's request gets no nudge from group-sort (NONE), so the agent never looks at it.
          const notReady = sorted.filter((p) => p.label !== 'REQUEST' || !p.draftReply || p.replyStatus !== (isSkip(p) ? 'NONE' : 'OPEN'));
          if (sorted.length !== DM_POSTS.length + 1 || notReady.length) throw new Error(`a probe is not the request its group makes: ${JSON.stringify(notReady)}`);

          // One send per run with a gap between sends: run until every DM probe is decided, at most twice as often.
          for (let i = 0; i < 2 * DM_POSTS.length && (await ourPosts()).some((p) => !isSkip(p) && !p.agentAction); i++) await replyRun();
          const posts = await ourPosts();
          const wrong = posts.filter((p) => {
            if (isSkip(p)) return p.agentAction !== null;
            return p.agentAction !== 'WOULD_DM' || p.agentReply !== p.draftReply || !/G-[0-9A-F]{8}/.test(p.agentReply ?? '') || !p.agentAt || p.agentMark;
          });
          if (wrong.length) throw new Error(`the would-send log is wrong for ${JSON.stringify(wrong.map(({ postId: id, agentAction, agentReply, agentAt, agentMark }) => ({ id, agentAction, agentReply, agentAt, agentMark })))}`);

          // A post is decided once: another run changes none of them.
          const before = JSON.stringify(posts.map((p) => [p.id, p.agentAction, p.agentAt]).sort());
          await replyRun();
          const after = JSON.stringify((await ourPosts()).map((p) => [p.id, p.agentAction, p.agentAt]).sort());
          if (after !== before) throw new Error('a second run decided an already decided post again');
        },
      },
      {
        // Every would-send waits on اليوم as رد الوكيل, with its template's score; صح marks it right and it leaves.
        name: 'group-replies-mark',
        async run() {
          const posts = (await ourPosts()).filter((p) => p.agentAction === 'WOULD_DM');
          const { items } = await route('/decisions', { limit: 100_000 });
          const mine = items.filter((item) => posts.some((p) => item.key === checkKey(p.id)));
          if (mine.length !== posts.length) throw new Error(`${mine.length} رد الوكيل items for ${posts.length} would-sends`);
          const first = mine[0];
          if (!/صح \d+ من \d+|لسه محدش قيّمه|جاهز/.test(first.detail ?? '') || !/محتاج 30 بـ 95%|جاهز/.test(first.detail ?? '')) throw new Error(`the item's detail has no score: ${first.detail}`);
          const answer = await route('/decisions/act', { key: first.key, action: 'approve', version: first.version });
          if (!answer.ok) throw new Error(`صح answered ${JSON.stringify(answer)}`);
          const marked = (await ourPosts()).find((p) => checkKey(p.id) === first.key);
          if (marked.agentMark !== 'RIGHT') throw new Error(`after صح the post is marked ${marked.agentMark}`);
          const again = await route('/decisions', { limit: 100_000 });
          if (again.items.some((item) => item.key === first.key)) throw new Error('the marked reply is still in القرارات');
        },
      },
      {
        // With ردود الجروبات off the next group-reply run is refused, and a new request waits undecided.
        name: 'group-replies-kill-switch',
        async run() {
          await setReplies(true);
          await route('/group-posts', { group: { link: dmLink }, posts: [{ postId: postId('late'), text: REQUESTS[7].text }] });
          await runJob('group-sort', { limit: 200 });
          const refused = await replyRun();
          if (refused?.paused !== 'groups.replies') throw new Error(`group-reply with the switch off answered ${JSON.stringify(refused)}`);
          const late = (await ourPosts()).find((p) => p.postId === postId('late'));
          if (late.agentAction) throw new Error(`the switch was off and the late post was decided: ${late.agentAction}`);
          await setReplies(false);
          await replyRun();
          const decided = (await ourPosts()).find((p) => p.postId === postId('late'));
          if (decided.agentAction !== 'WOULD_DM') throw new Error(`back on, the late post is ${decided.agentAction}`);
        },
      },
      { name: 'cleanup-group-replies', run: remove },
    ],
    { cleanup: remove },
  );
};

export const group = {
  name: 'group-replies',
  order: 177,
  steps: groupRepliesSteps,
  scope: [
    { glob: 'packages/twenty-apps/alameen/src/logic-functions/group-repl*.logic-function.ts', why: 'the reply agent job and its pause route' },
    { glob: 'packages/twenty-apps/alameen/src/groups/{agent,agent-run,ingest}.ts', why: 'the reply agent, and the post link its queue item shows' },
    { glob: 'packages/twenty-apps/alameen/src/command-center/groups/**', why: 'the رد الوكيل decision' },
    { glob: 'packages/twenty-apps/alameen/src/command-center/modules/groups.module.ts', why: 'the groups module: its job and switch' },
    { glob: 'packages/twenty-apps/alameen/src/objects/{group,group-post}.object.ts', why: 'reply mode and the agent fields' },
  ],
};
