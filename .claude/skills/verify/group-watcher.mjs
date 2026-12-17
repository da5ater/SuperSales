// Steps for the group watcher (features/group-watcher.md, B15 #77 slice 2): the desktop job
// packages/alameen-desktop/jobs/group-watcher.mjs reads a watched group on a fake Facebook (no account exists here),
// sends its posts to the real /s/group-posts, and keeps its run row on شغال دلوقتي. A second run stores nothing new;
// a Facebook checkpoint fails the run with the Arabic reason. Post ids carry the run's stamp; cleanup destroys every
// row the steps made, the run row included, so no FAILED card is left on اليوم.
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { OURS, workspaceApi } from './api.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const JOBS = join(HERE, '../../../packages/alameen-desktop/jobs');
const WATCHER_RUN_ID = 'jobRun.groups.watcher';

export const groupWatcherSteps = ({ SERVER, DEV }) => {
  const { graphql, route, runJob } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const run = Date.now();
  const slug = `verify-watch-${run}`;
  const link = `https://www.facebook.com/groups/${slug}`;
  const postId = (n) => `w${run}-${n}`;
  // Invented posts; the third is long enough that the fake cuts it behind "See more".
  const LONG = `مطلوب شقة للإيجار في دسوق قريبة من شارع الجيش، تلات أوض وصالة، دور تاني أو تالت، الميزانية لحد ٤ آلاف في الشهر، يفضل تشطيب سوبر لوكس وفيها عداد كهربا منفصل، والدفع كل ٣ شهور مقدم. ${'التفاصيل كاملة. '.repeat(6)}`;
  const POSTS = [
    { postId: postId(1), text: 'مطلوب أرض مباني في دسوق لحد ٥ مليون كاش', author: 'عضو 1', age: '2h' },
    { postId: postId(2), text: 'للبيع شقة ١٢٠ متر في شارع الجيش بسعر مليون ونص', author: 'عضو 2', age: '3h' },
    { postId: postId(3), text: LONG, author: 'عضو 3', age: '5h' },
    { postId: postId(4), text: 'حد يعرف رقم سمسار كويس في دسوق؟', author: 'عضو 4', age: '1d' },
    { postId: postId(5), text: 'محل للإيجار على الكورنيش ٤٠ متر', author: 'عضو 5', age: '1d' },
    { postId: postId(6), text: 'مطلوب بيت قديم في الحي التاني للهد', author: 'عضو 6', age: '2d' },
    { postId: postId(7), text: 'أرض زراعي ٣ قراريط للبيع قريبة من الطريق', author: 'عضو 7', age: '2d' },
  ];
  const state = { fake: null, dir: null };

  const fake = async () => {
    if (!state.fake) {
      const { startFakeFacebook } = await import(join(JOBS, 'lib/fake-facebook.mjs'));
      state.fake = await startFakeFacebook({ groups: { [`/groups/${slug}`]: POSTS } });
    }
    return state.fake;
  };
  // Runs the watcher once to its end the way the desktop shell does, through group-watcher.sh (it finds the
  // workspace, mints its key and sets the server URL); resolves with its exit code and output.
  const watch = async () => {
    const { origin } = await fake();
    state.dir ??= mkdtempSync(join(tmpdir(), 'group-watcher-verify-'));
    const { chromium } = await import('playwright');
    const env = {
      ...process.env,
      ALAMEEN_WATCHER_DIR: state.dir,
      FACEBOOK_ORIGIN: origin,
      WATCHER_SCROLL_PAUSE_MS: '50-100',
      WATCHER_CHROME: process.env.WATCHER_CHROME || chromium.executablePath(),
    };
    return new Promise((resolve) =>
      execFile(join(DEV, 'group-watcher.sh'), [], { env, timeout: 180_000 }, (error, stdout, stderr) =>
        resolve({ code: error ? (error.code ?? 1) : 0, out: `${stdout}\n${stderr}` })));
  };
  const ourPosts = async () =>
    (await gql(`{ groupPosts(filter: { postId: { startsWith: ${JSON.stringify(`w${run}-`)} } }, first: 200) { edges { node { id postId text authorLink { primaryLinkUrl } } } } }`)).groupPosts.edges.map((e) => e.node);
  const runRow = async () =>
    (await gql(`{ jobRuns(filter: { jobKey: { eq: "groups.watcher" } }) { edges { node { id status step error } } } }`)).jobRuns.edges[0]?.node ?? null;

  const repliesSwitch = async () => (await route('/health')).modules.find((m) => m.module === 'groups').switches.find((s) => s.key === 'replies');
  // The checkpoint step leaves ردود الجروبات off; nothing else in the pass expects it so.
  const repliesOn = async () => {
    const replies = await repliesSwitch();
    if (!replies.off) return;
    const answer = await route('/switches/set', { module: 'groups', key: 'replies', off: false, version: replies.version });
    if (!answer.ok) throw new Error(`ردود الجروبات back on: ${JSON.stringify(answer)}`);
  };

  const remove = async () => {
    await repliesOn();
    const posts = await ourPosts();
    if (posts.length) await gql(`mutation { destroyGroupPosts(filter: { id: { in: ${JSON.stringify(posts.map((p) => p.id))} } }) { id } }`);
    await gql(`mutation { destroyGroups(filter: { url: { primaryLinkUrl: { eq: ${JSON.stringify(link)} } } }) { id } }`);
    await gql('mutation { destroyJobRuns(filter: { jobKey: { eq: "groups.watcher" } }) { id } }');
    await state.fake?.close();
    state.fake = null;
    if (state.dir) rmSync(state.dir, { recursive: true, force: true });
    state.dir = null;
  };

  return Object.assign(
    [
      {
        // A watched group made by hand; the watcher reads its feed, skips the comments, opens "See more", and every
        // post arrives once with its author, and the run row ends DONE.
        name: 'group-watcher-run',
        async run() {
          await gql(`mutation($data: [GroupCreateInput!]!) { createGroups(data: $data) { id } }`, {
            data: [{ name: `جروب الواتشر ${run}`, url: { primaryLinkUrl: link }, watched: true }],
          });
          const first = await watch();
          if (first.code !== 0) throw new Error(`the watcher exited ${first.code}: ${first.out.slice(-800)}`);
          const posts = await ourPosts();
          if (posts.length !== POSTS.length) throw new Error(`${posts.length} of ${POSTS.length} posts arrived: ${first.out.slice(-800)}`);
          const long = posts.find((p) => p.postId === postId(3));
          if (long?.text !== LONG.trim()) throw new Error(`the "See more" post arrived cut: ${JSON.stringify(long?.text?.slice(-80))}`);
          if (!posts.every((p) => /\/user\/\d+/.test(p.authorLink?.primaryLinkUrl ?? ''))) throw new Error(`a post has no author link: ${JSON.stringify(posts.map((p) => p.authorLink))}`);
          const row = await runRow();
          if (row?.status !== 'DONE') throw new Error(`the run row reads ${JSON.stringify(row)}`);
          const writes = (await fake()).requests.filter((r) => r.method !== 'GET');
          if (writes.length) throw new Error(`the watcher sent ${JSON.stringify(writes)} to Facebook`);
        },
      },
      {
        // The same feed again: nothing new is stored.
        name: 'group-watcher-again',
        async run() {
          const again = await watch();
          if (again.code !== 0) throw new Error(`the second run exited ${again.code}: ${again.out.slice(-800)}`);
          const posts = await ourPosts();
          if (posts.length !== POSTS.length) throw new Error(`the second run left ${posts.length} posts, expected ${POSTS.length}`);
          const summary = JSON.parse(again.out.trim().split('\n').filter((l) => l.startsWith('{')).at(-1) ?? '{}');
          if (summary.created !== 0) throw new Error(`the second run created ${summary.created}: ${again.out.slice(-800)}`);
        },
      },
      {
        // Facebook asks for a checkpoint: the run stops, fails with the Arabic reason, stores nothing, and turns the
        // group replies' kill switch off (B15 slice 6), so the next group-reply run is refused.
        name: 'group-watcher-checkpoint',
        async run() {
          await repliesOn();
          (await fake()).setMode('checkpoint');
          const blocked = await watch();
          if (blocked.code !== 3) throw new Error(`a checkpoint exited ${blocked.code}, expected 3: ${blocked.out.slice(-800)}`);
          const row = await runRow();
          if (row?.status !== 'FAILED' || !row.error?.includes('فيسبوك')) throw new Error(`the run row reads ${JSON.stringify(row)}`);
          const replies = await repliesSwitch();
          if (!replies.off || !String(replies.changedBy ?? '').includes('فيسبوك')) throw new Error(`after the checkpoint ردود الجروبات reads ${JSON.stringify(replies)}`);
          const refused = await runJob('group-reply');
          if (refused?.paused !== 'groups.replies') throw new Error(`group-reply after the checkpoint answered ${JSON.stringify(refused)}`);
        },
      },
      {
        name: 'cleanup-group-watcher',
        async run() {
          await remove();
          if ((await ourPosts()).length || (await runRow())) throw new Error('watcher rows are left after cleanup');
        },
      },
    ],
    { cleanup: remove },
  );
};

// Registers this module's steps with verify.mjs (groups.mjs). After group-posts (175): same objects, its own rows.
export const group = {
  name: 'group-watcher',
  order: 176,
  steps: groupWatcherSteps,
  scope: [
    { glob: 'packages/alameen-desktop/jobs/**', why: 'the group watcher' },
    { glob: 'alameen/dev/group-watcher.sh', why: 'how the desktop shell starts the watcher; the steps run it' },
    { glob: 'packages/alameen-desktop/{package.json,yarn.lock}', why: 'the watcher\'s playwright-core' },
    { glob: 'packages/twenty-apps/alameen/src/groups/ingest.ts', why: 'the route the watcher sends to' },
    { glob: 'packages/twenty-apps/alameen/src/logic-functions/group-posts.logic-function.ts', why: 'the route the watcher sends to' },
  ],
};
