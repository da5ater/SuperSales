import assert from 'node:assert/strict';
// Steps for الاتصالات (features/connections.md, #148). Meta and the AI provider are stand-in servers on free local
// ports: the steps point the app's variables at them and put the variables back at cleanup. They refuse to run
// over a real token or key (a secret reads back masked, so it can never be saved and restored, see realtor-line.mjs).
import { facebookProvider, verifyFacebook } from './facebook-provider.mjs';
import { trialProvider } from './trial-provider.mjs';
import { openToday } from './today.mjs';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

import { OURS, TEST, untilServer, workspaceApi } from './api.mjs';

const PAGE_ID = '700100200300';
// Under 10 characters: Twenty reads a secret that short back as the bare mask, like an empty one (realtor-line.mjs).
const PAGE_TOKEN = 'vfy-pg148';
const READ_PAGE_TOKEN = 'vfy-read-only';
const USER_TOKEN = 'vfy-u235';
const COMMENT_SECRET = 'vfy-c263';
const VERIFY_TOKEN = 'vfy-t263';
const FB_APP = '90235';
const GOOD_KEY = 'vfy-ok148';
const BAD_KEY = 'vfy-no148';
const MASK = '********';
const MODEL = 'verify-tiny';
const EXPIRES_IN_DAYS = 5;
const VARIABLES = ['FB_COMMENTS_REDIRECT_URI', 'TEST_CONNECTION_ORIGIN', 'VIVIA_TEST_SESSION', 'FB_COMMENTS_APP_SECRET', 'FB_COMMENTS_VERIFY_TOKEN', 'FB_COMMENTS_APP_ID', 'FB_COMMENTS_USER_TOKEN', 'FB_PAGE_ID', 'FB_PAGE_TOKEN', 'FB_GRAPH_URL', 'AI_BASE_URL', 'AI_API_KEY', 'AI_MODEL'];
const SECRETS = ['VIVIA_TEST_SESSION', 'FB_COMMENTS_APP_SECRET', 'FB_COMMENTS_VERIFY_TOKEN', 'FB_COMMENTS_USER_TOKEN', 'FB_PAGE_TOKEN', 'AI_API_KEY'];
const NOT_ALLOWED = 'التوصيل لصاحب الحساب بس';

export const confirmsPrivateComments = ({ data, errors }) => {
  if (errors?.length) {
    return !data?.pageComments && errors.every(({ extensions }) =>
      extensions?.subCode === 'PERMISSION_DENIED' || extensions?.code === 'PERMISSION_DENIED');
  }
  const edges = data?.pageComments?.edges;
  return Array.isArray(edges) && edges.length === 0;
};

// Meta's debug_token for the page token (valid, the two page scopes, ends in EXPIRES_IN_DAYS days), and an
// OpenAI-style chat completion that takes GOOD_KEY only. Every request is kept so a step can check what was sent.
export const startStandIn = async () => {
  const trial = trialProvider(PAGE_ID, FB_APP, PAGE_TOKEN, READ_PAGE_TOKEN);
  const facebook = facebookProvider(FB_APP, 'local-facebook-only', trial.registerPage);
  const calls = [];
  let subscribed = false;
  const access = { revoked: false };
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const url = new URL(req.url, 'http://stand-in');
      const body = Buffer.concat(chunks).toString();
      const oauth = facebook.accepts(req.headers.authorization);
      if (!oauth && !url.pathname.startsWith('/trial/') && !url.pathname.includes('/oauth')) {
        calls.push({ method: req.method, path: url.pathname, query: url.searchParams, authorization: req.headers.authorization ?? null, body });
      }
      const send = (status, json) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(json));
      };
      if (['/v26.0/dialog/oauth', '/v26.0/oauth/access_token'].includes(url.pathname)) return facebook.handle(req, res, url, body, send);
      if (!oauth && req.headers.authorization?.startsWith('Bearer local-grant-')) return send(401, {});
      if (url.pathname.startsWith('/trial/') || trial.parents.has(url.pathname.split('/')[2])) return trial.handle(req, res, url, body, send);
      const signedIn = trial.signedIn(req.headers.authorization);
      if (url.pathname.endsWith('/debug_token')) {
        if (url.searchParams.get('input_token') !== PAGE_TOKEN) return send(200, { data: { is_valid: false, error: { message: 'Invalid OAuth access token' } } });
        const expiresAt = Math.floor(Date.now() / 1000) + EXPIRES_IN_DAYS * 86_400 - 3600;
        return send(200, { data: { is_valid: true, type: 'PAGE', expires_at: expiresAt, scopes: ['pages_manage_posts', 'pages_read_engagement'] } });
      }
      if (oauth || signedIn || req.headers.authorization === `Bearer ${USER_TOKEN}`) {
        if (url.pathname === '/v26.0/app') return send(200, { id: FB_APP });
        if (url.pathname === '/v26.0/me/permissions') {
          const grants = ['pages_show_list', 'pages_manage_metadata', 'pages_read_engagement', 'pages_read_user_content'];
          if (signedIn && trial.access.engagement) grants.push('pages_manage_engagement');
          return send(200, { data: grants.map((permission) => ({ permission, status: access.revoked && permission === 'pages_read_user_content' ? 'declined' : 'granted' })) });
        }
        if (url.pathname === '/v26.0/me/accounts') return send(200, { data: [{ id: PAGE_ID, name: 'مكتب تجريبي · Example Realty', tasks: signedIn && trial.access.moderate ? ['MANAGE', 'MODERATE'] : ['MANAGE'] }] });
        if (url.pathname === `/v26.0/${PAGE_ID}`) return send(200, { access_token: oauth && !signedIn ? READ_PAGE_TOKEN : PAGE_TOKEN });
      }
      if ([`Bearer ${PAGE_TOKEN}`, `Bearer ${READ_PAGE_TOKEN}`].includes(req.headers.authorization)) {
        if (url.pathname === '/v26.0/me') return send(200, { id: PAGE_ID });
        if (url.pathname === `/v26.0/${PAGE_ID}/subscribed_apps`) {
          if (req.method === 'GET') return send(200, { data: subscribed ? [{ id: FB_APP, subscribed_fields: ['feed'] }] : [] });
          if (req.method === 'POST' && body === 'subscribed_fields=feed') {
            subscribed = true;
            return send(200, { success: true });
          }
        }
      }
      if (url.pathname === '/v1/chat/completions') {
        if (req.headers.authorization !== `Bearer ${GOOD_KEY}`) return send(401, { error: { message: 'Incorrect API key provided' } });
        return send(200, { choices: [{ message: { role: 'assistant', content: 'p' } }] });
      }
      return send(404, { error: { message: `stand-in: no ${url.pathname}` } });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, access, trial, facebook, close: () => new Promise((resolve) => server.close(resolve)) };
};

export const connectionsSteps = ({ SERVER, DEV, shot }) => {
  const { graphql, metadata, route, signIn, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const made = { saved: null, standIn: null };

  let appId = null;
  const variables = async () => {
    appId ??= (await metadata(OURS, '{ findManyApplications { id name } }')).findManyApplications.find((a) => a.name === 'عقارات الأمين').id;
    return Object.fromEntries(
      (await metadata(OURS, `{ findOneApplication(id: "${appId}") { applicationVariables { key value } } }`)).findOneApplication.applicationVariables.map((v) => [v.key, v.value]),
    );
  };
  // Twenty never reads a secret back, so it can't be restored: refuse to run over a real one. A secret of 10+
  // characters reads as its first characters and the mask; empty, or this group's, as the bare mask.
  const refuseRealSecrets = (now) => {
    const real = SECRETS.filter((key) => now[key] && now[key] !== MASK);
    if (real.length) throw new Error(`${real.join(', ')} already set on this stack; the steps would overwrite real keys. Clear them first.`);
  };
  const setVariables = async (values) => {
    if (!made.saved) {
      const now = await variables();
      refuseRealSecrets(now);
      // A run that died before its cleanup left addresses of its closed stand-in: those go back to empty.
      made.saved = Object.fromEntries(Object.entries(now).map(([key, value]) => [key, /^http:\/\/127\.0\.0\.1:/.test(value ?? '') ? '' : value]));
    }
    for (const [key, value] of Object.entries(values)) {
      await metadata(OURS, 'mutation($k: String!, $v: String!, $a: UUID!) { updateOneApplicationVariable(key: $k, value: $v, applicationId: $a) }', { k: key, v: value, a: appId });
    }
    // Twenty serves a workspace's variables from a cache for about 10 s after a change.
    await new Promise((resolve) => setTimeout(resolve, 11_000));
  };
  const standIn = async () => (made.standIn ??= await startStandIn());

  const openConnections = async (page) => {
    await page.getByText('Connections', { exact: true }).first().click();
    await page.waitForURL(/\/page\/[0-9a-f-]{36}/);
    await page.reload();
    await page.getByTestId('connection-ai').waitFor({ state: 'visible', timeout: 30000 });
  };
  const chip = (page, account) => page.getByTestId(`connection-state-${account}`);
  // Exact: "مش متوصل" holds "متوصل".
  const chipReads = async (page, account, text, timeout = 15000) => {
    try { await chip(page, account).filter({ hasText: new RegExp(`^${text}$`) }).waitFor({ state: 'visible', timeout }); }
    catch { throw new Error(`the ${account} card reads "${await chip(page, account).innerText().catch(() => '?')}", not "${text}"`); }
  };
  const status = (account) => route('/connections', {}, account);

  const reviewConfiguredPage = async (page, stand, id, postKey, commentKey) => {
    const gql = (query) => graphql(OURS, query);
    const suffix = postKey.split('_')[1];
    const name = 'عرض المراجعة ' + suffix;
    const card = page.getByTestId('page-review-' + id).first();
    const review = card.getByText('Review suggested reply', { exact: true });
    const manual = card.getByText('Reply myself', { exact: true });
    const noSend = async () => {
      assert.equal(await card.getByText(/Approve draft|Test the reply locally|Reply ID/).count(), 0);
      assert.equal(stand.trial.access.posts, 0);
    };
    const state = async () => (await gql(`{ pageComments(filter: { id: { eq: "${id}" } }) { edges { node { replyState } } } }`)).pageComments.edges[0].node.replyState;
    let property, listing, post;
    try {
      property = (await gql(`mutation { createProperty(data: { name: "عقار المراجعة ${suffix}", propertyType: APARTMENT }) { id } }`)).createProperty.id;
      listing = (await gql(`mutation { createListing(data: { name: "${name}", propertyId: "${property}", dealType: SALE, status: AVAILABLE,
        askingPrice: { amountMicros: 1500000000000, currencyCode: "EGP" }, lastConfirmedAt: "${new Date().toISOString()}" }) { id } }`)).createListing.id;
      await gql(`mutation { updateListing(id: "${listing}", data: { limitedReplies: "on:${listing}:${property}:${randomUUID()}" }) { id } }`);
      post = (await gql(`mutation { createPost(data: { name: "بوست المراجعة ${suffix}", listingId: "${listing}", caption: "السعر المعلن: 1500000 جنيه", channel: FB_PAGE, status: PUBLISHED }) { id } }`)).createPost.id;
      await gql(`mutation { updatePost(id: "${post}", data: { externalPostId: "${postKey}" }) { id } }`);
      await openToday(page);
      await page.getByTestId('decision-posts.page.question.' + id).first().filter({ hasText: name }).waitFor();
      const mapping = (await route('/decisions', { limit: 1000 })).items.find((item) => item.recordId === id)?.pageReview;
      assert.ok(mapping);
      const act = (action, reviewKey, account) => route('/connections/page-feed', { action, id, mapping, reviewKey }, account);
      for (const action of ['page-preview', 'page-takeover', 'deliver']) assert.equal((await act(action, undefined, 'agent')).detail, NOT_ALLOWED);
      await review.press('Enter');
      await card.getByText(/The asking price matches the advertised price/).waitFor();
      const visible = await card.innerText();
      for (const part of [commentKey, '١٬٥٠٠٬٠٠٠', 'Nothing will be sent to Facebook']) assert.ok(visible.includes(part));
      await noSend();
      const preview = await act('page-preview');
      assert.ok(preview.reviewKey && !preview.revision && !preview.receipt);
      assert.ok(!(await act('deliver', preview.reviewKey)).receipt);
      stand.access.revoked = true;
      await review.press('Enter');
      await card.getByText(/Reconnect the page/).waitFor();
      assert.equal(await manual.count(), 0);
      await act('page-takeover', preview.reviewKey);
      assert.ok(!await state());
      stand.access.revoked = false;
      await gql(`mutation { updateListing(id: "${listing}", data: { askingPrice: { amountMicros: 1550000000000, currencyCode: "EGP" } }) { id } }`);
      await act('page-takeover', preview.reviewKey);
      assert.ok(!await state());
      await page.reload();
      await review.press('Space');
      await card.getByText(/The price is missing or different/).waitFor();
      await noSend();
      await manual.press('Enter');
      await untilServer('manual review without trial', state, (value) => value === 'manual');
      await page.reload();
      await review.press('Enter');
      await card.getByText(/You took over this comment/).waitFor();
      await noSend();
      await shot(page, 'connections-page-manual');
    } finally {
      stand.access.revoked = false;
      if (post) await gql(`mutation { destroyPosts(filter: { id: { eq: "${post}" } }) { id } }`);
      if (listing) await gql(`mutation { deleteListings(filter: { id: { eq: "${listing}" } }) { id } }`);
      if (property) await gql(`mutation { deleteProperties(filter: { id: { eq: "${property}" } }) { id } }`);
      await removeEventsAbout([id, post, listing, property]);
    }
  };

  const cleanup = async () => {
    if (made.saved) {
      // Secrets go back to empty: the run refused to start over a real one.
      const back = Object.fromEntries(VARIABLES.map((key) => [key, SECRETS.includes(key) ? '' : (made.saved[key] ?? '')]));
      for (const [key, value] of Object.entries(back)) {
        await metadata(OURS, 'mutation($k: String!, $v: String!, $a: UUID!) { updateOneApplicationVariable(key: $k, value: $v, applicationId: $a) }', { k: key, v: value, a: appId });
      }
    }
    if (made.standIn) await made.standIn.close();
    Object.assign(made, { saved: null, standIn: null });
  };

  return Object.assign(
    [
      {
        // With nothing connected: three cards, Meta and the AI مش متوصل, Vivia لسه, and the Admin's وصّل.
        name: 'connections-cards',
        async run({ page }) {
          await setVariables(Object.fromEntries(VARIABLES.map((key) => [key, ''])));
          await openConnections(page);
          for (const account of ['meta', 'vivia', 'ai']) await page.getByTestId(`connection-${account}`).waitFor({ state: 'visible', timeout: 10000 });
          await chipReads(page, 'meta', 'Disconnected');
          const setup = page.getByTestId('facebook-setup');
          await setup.filter({ hasText: 'FB_COMMENTS_REDIRECT_URI' }).waitFor();
          const detail = await setup.innerText();
          if (!['FB_COMMENTS_APP_ID', 'FB_COMMENTS_APP_SECRET', 'FB_PAGE_ID'].every((key) => detail.includes(key)) ||
              await page.getByTestId('facebook-start').count()) throw new Error('Missing Facebook setup guidance');
          await chipReads(page, 'vivia', 'Pending');
          await chipReads(page, 'ai', 'Disconnected');
          await page.getByTestId('connections-ai-open').waitFor({ state: 'visible', timeout: 5000 });
          await page.getByTestId('connection-feed').getByText(/^Required to connect comments:.*FB_COMMENTS_APP_ID/).waitFor({ state: 'visible' });
          await shot(page, 'connections-empty');
        },
      },
      {
        // A page token that ends in 5 days: the Meta card reads بيخلص بعد 5 يوم; the answer carries no token.
        name: 'connections-meta-expiring',
        async run({ page }) {
          const stand = await standIn();
          await setVariables({ FB_GRAPH_URL: stand.url, FB_PAGE_ID: PAGE_ID, FB_PAGE_TOKEN: PAGE_TOKEN, FB_COMMENTS_APP_ID: FB_APP, FB_COMMENTS_USER_TOKEN: USER_TOKEN });
          const answer = await status('verify');
          const meta = answer.accounts.find((account) => account.account === 'meta');
          if (meta?.state !== 'expiring' || meta.daysLeft !== EXPIRES_IN_DAYS) throw new Error(`/s/connections answered Meta ${JSON.stringify(meta)}`);
          if (JSON.stringify(answer).includes(PAGE_TOKEN)) throw new Error('/s/connections answered with the page token in it');
          if (!stand.calls.some((call) => call.path.endsWith('/debug_token') && call.query.get('input_token') === PAGE_TOKEN)) throw new Error('Meta was never asked about the token');
          await openConnections(page);
          await chipReads(page, 'meta', `Expires in ${EXPIRES_IN_DAYS} days`);
          await shot(page, 'connections-meta-expiring');
        },
      },
      {
        name: 'connections-page-feed',
        async run({ page }) {
          const stand = await standIn();
          await setVariables({ FB_GRAPH_URL: stand.url, FB_PAGE_ID: PAGE_ID, FB_COMMENTS_APP_ID: FB_APP, FB_COMMENTS_USER_TOKEN: USER_TOKEN, FB_COMMENTS_APP_SECRET: COMMENT_SECRET, FB_COMMENTS_VERIFY_TOKEN: VERIFY_TOKEN });
          const action = { action: 'subscribe', pageId: PAGE_ID, appId: FB_APP };
          const before = stand.calls.length;
          const seat = await route('/connections/page-feed', action, 'agent');
          if (seat.detail !== NOT_ALLOWED || stand.calls.length !== before) throw new Error('seat subscription was not denied before contacting Meta');
          await openConnections(page);
          const writes = () => stand.calls.filter((call) => call.method === 'POST' && call.path.startsWith('/v26.0/'));
          const feed = page.getByTestId('connection-feed');
          await feed.getByText(/pages_manage_engagement/).waitFor({ state: 'visible' });
          if (writes().length || !(await feed.innerText()).includes(PAGE_ID)) throw new Error('expected only a preview for the configured Page');
          await page.getByTestId('connections-feed-subscribe').click();
          const confirmed = page.getByTestId('connections-feed-confirmed');
          await confirmed.waitFor({ state: 'visible' });
          await page.reload();
          await confirmed.waitFor({ state: 'visible' });
          const answer = await route('/connections/page-feed', {}, 'verify');
          if (answer.state !== 'subscribed' || answer.pageId !== PAGE_ID || answer.appId !== FB_APP) throw new Error('subscription missing on readback');
          const visible = JSON.stringify(answer) + (await feed.innerText());
          if ([PAGE_TOKEN, USER_TOKEN].some((token) => visible.includes(token))) throw new Error('token visible in subscription response');
          if (writes().length !== 1 || writes()[0].path !== `/v26.0/${PAGE_ID}/subscribed_apps`) throw new Error('expected one Page subscription only');
          await shot(page, 'connections-page-feed');
          const recheck = page.getByTestId('connections-recheck');
          stand.access.revoked = true;
          try {
            await recheck.press('Enter');
            await feed.getByText(/pages_read_user_content/).waitFor({ state: 'visible' });
            if (await confirmed.count() || await page.getByTestId('connections-feed-subscribe').count()) throw new Error('revoked Page still actionable');
            const detail = await feed.innerText();
            if (!detail.includes(PAGE_ID) || !detail.includes('reconnect the page') || detail.includes('FB_COMMENTS_USER_TOKEN') || !detail.includes('Check again')) throw new Error('missing Page recovery steps');
            if ([PAGE_TOKEN, USER_TOKEN].some((token) => detail.includes(token))) throw new Error('token visible during recovery');
            await shot(page, 'connections-page-revoked');
          } finally {
            stand.access.revoked = false;
          }
          await recheck.click();
          await confirmed.waitFor({ state: 'visible' });
          if (writes().length !== 1) throw new Error('rechecking Page access wrote another subscription');
        },
      },
      {
        name: 'connections-page-comments',
        async run({ page }) {
          const stand = await standIn();
          const before = stand.calls.length;
          if ((await variables()).FB_GRAPH_URL !== stand.url) throw new Error('Run connections-page-feed with the comment probe');
          const url = `${SERVER}/s/page-comments`;
          const challenge = async (token) => (await fetch(`${url}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=26345`)).text();
          if ((await challenge(VERIFY_TOKEN)) !== '26345' || (await challenge('wrong')).includes('26345')) throw new Error('Page verification token gate failed');

          const postKey = `${PAGE_ID}_${Date.now()}`;
          const commentKey = `${postKey.split('_')[1]}_123`;
          const value = { item: 'comment', verb: 'add', from: { id: '987' }, post_id: postKey, comment_id: commentKey, message: 'بكام؟', created_time: 1700000000 };
          const post = async (changes, valid = true) => {
            const entry = { id: PAGE_ID, time: 1700000001, changes: changes.map((item) => ({ field: 'feed', value: item })) };
            const body = JSON.stringify({ object: 'page', entry: [entry] }, null, 1);
            const signature = createHmac('sha256', COMMENT_SECRET).update(body).digest('hex');
            const response = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': `sha256=${signature}` },
              body: valid ? body : body + ' ',
            });
            if (!response.ok || JSON.stringify(await response.json()) !== JSON.stringify({ ok: valid })) throw new Error('Unexpected public Page callback response');
          };
          const query = `{ pageComments(filter: { postKey: { eq: "${postKey}" } }) {
            edges { node { id status pageKey postKey commentKey commentText occurredAt } }
          } }`;
          const read = async (workspace = OURS) => (await graphql(workspace, query)).pageComments.edges.map(({ node }) => node);
          if ((await read()).length) throw new Error('Page comment probe already exists');
          try {
            await post([value], false);
            await post([{ ...value, from: { id: PAGE_ID } }]);
            if ((await read()).length || stand.calls.length !== before) throw new Error('Tampered or self comment reached the app');
            await post([value, value]);
            await post([value]);
            const rows = await read();
            const row = rows[0];
            if (rows.length !== 1 || row.pageKey !== PAGE_ID || row.commentKey !== commentKey || row.commentText !== value.message ||
                row.status !== 'RECEIVED' || Date.parse(row.occurredAt) !== value.created_time * 1000) throw new Error('Expected one original Page comment after replay');
            if ((await read(TEST)).length) throw new Error('Comment crossed the workspace boundary');
            for (const account of ['agent', 'dad', 'outsider']) {
              const response = await fetch(`${SERVER}/graphql`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${await signIn(account)}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ query }),
              });
              const result = await response.json();
              if (!response.ok || !confirmsPrivateComments(result)) {
                throw new Error(`Could not confirm private comment access for ${account}`);
              }
            }
            await reviewConfiguredPage(page, stand, row.id, postKey, commentKey);
            const check = async (status) => {
              const current = await read();
              if (current.length !== 1 || current[0].id !== row.id || current[0].status !== status || current[0].commentText) throw new Error(`Expected one cleared ${status} row`);
            };
            const sparse = { item: 'comment', comment_id: commentKey, post_id: null };
            await graphql(OURS, `mutation { deletePageComment(id: "${row.id}") { id } }`);
            try {
              if ((await read()).length) throw new Error('Expected the comment to be in the trash');
              await post([{ ...sparse, verb: 'edited', from: {} }]);
              if ((await read()).length) throw new Error('Edit restored a trashed comment');
            } finally {
              await graphql(OURS, `mutation { restorePageComment(id: "${row.id}") { id } }`);
            }
            await check('RECHECK');
            await post([{ ...sparse, verb: 'remove', from: null }]);
            await post([value]);
            await check('REMOVED');
            const calls = stand.calls.slice(before);
            if (!calls.some((call) => call.path.endsWith('/subscribed_apps')) || calls.some((call) => call.method !== 'GET')) throw new Error('Expected only Page access reads');
          } finally {
            const ids = (await read()).map(({ id }) => id);
            if (ids.length) await graphql(OURS, `mutation { destroyPageComments(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
          }
        },
      },
      {
        name: 'connections-recovery',
        async run({ page }) {
          const stand = await standIn();
          await setVariables({ TEST_CONNECTION_ORIGIN: stand.url, FB_COMMENTS_USER_TOKEN: '', VIVIA_TEST_SESSION: '' });
          await openToday(page);
          await page.getByTestId('trial-start-page').first().waitFor({ state: 'visible' });
          await shot(page, 'connections-reconnect-today');
          const denied = await route('/connections/page-feed', { action: 'start', account: 'page' }, 'agent');
          if (denied.url || denied.detail !== NOT_ALLOWED) throw new Error('Restricted seat could start consent');
          await openConnections(page);
          for (const account of ['page', 'vivia']) {
            await page.getByTestId('trial-start-' + account).click();
            const link = page.getByTestId('trial-open-' + account);
            await link.waitFor({ state: 'visible' });
            if (!(await link.getAttribute('href'))?.startsWith(stand.url + '/trial/consent/')) throw new Error('Consent escaped loopback');
            const popup = page.waitForEvent('popup');
            await link.click();
            const window = await popup;
            try {
              await window.getByText('موافق', { exact: true }).click();
              await window.getByText('تمت الموافقة').waitFor();
            } finally { await window.close(); }
            await page.getByTestId('trial-finish-' + account).click();
            await page.getByTestId(account === 'page' ? 'connection-meta' : 'connection-vivia').getByText(/Test sign-in complete/).waitFor();
          }
          await untilServer('both trial sessions survive reload', async () => (await status('verify')).trial, (rows) =>
            rows?.length === 2 && rows.every((item) => item.lastAlive && !item.warning));
          await page.reload();
          await page.getByTestId('connection-vivia').getByText(/Last connection/).waitFor();
          if ((await page.locator('body').innerText()).includes('trial-')) throw new Error('Visible trial credential');
          await shot(page, 'connections-trial-alive');
        },
      },
      {
        name: 'connections-facebook',
        async run({ page }) {
          await verifyFacebook({ page, SERVER, stand: await standIn(), setVariables, openConnections, route, graphql, signIn, shot,
            app: FB_APP, secret: COMMENT_SECRET, pageId: PAGE_ID });
        },
      },
      {
        name: 'connections-reply-once',
        async run({ page }) {
          const stand = await standIn();
          const gql = (query) => graphql(OURS, query);
          const suffix = String(Date.now());
          const postKey = PAGE_ID + '_' + suffix;
          const parent = suffix + '_125';
          const second = suffix + '_126';
          const at = Math.floor(Date.now() / 1000);
          const value = (id) => ({ item: 'comment', verb: 'add', post_id: postKey, comment_id: id, from: { id: '987', name: 'سارة' }, message: 'بكام؟', created_time: at });
          const notify = async (changes = [value(parent), value(second)]) => {
            const body = JSON.stringify({ object: 'page', entry: [{ id: PAGE_ID, changes: changes.map((value) => ({ field: 'feed', value })) }] });
            const signature = createHmac('sha256', COMMENT_SECRET).update(body).digest('hex');
            const response = await fetch(SERVER + '/s/page-comments', { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + signature }, body });
            if (!response.ok || !(await response.json()).ok) throw new Error('Trial callback failed');
          };
          const comments = async (workspace = OURS) => (await graphql(workspace, `{ pageComments(filter: { postKey: { eq: "${postKey}" } }) { edges { node { id commentKey replyState status authorName } } } }`)).pageComments.edges.map((e) => e.node);
          let property, listing, post, duplicate;
          try {
            property = (await gql(`mutation { createProperty(data: { name: "تجربة رد ${suffix}", propertyType: APARTMENT }) { id } }`)).createProperty.id;
            listing = (await gql(`mutation { createListing(data: { name: "عرض تجربة ${suffix}", propertyId: "${property}", dealType: SALE, status: AVAILABLE,
              askingPrice: { amountMicros: 1500000000000, currencyCode: "EGP" }, bottomPrice: { amountMicros: 999777000000, currencyCode: "EGP" },
              lastConfirmedAt: "${new Date().toISOString()}" }) { id } }`)).createListing.id;
            await gql(`mutation { updateListing(id: "${listing}", data: { limitedReplies: "on:${listing}:${property}:${randomUUID()}" }) { id } }`);
            for (const id of [parent, second]) stand.trial.parents.set(id, { id, post: { id: postKey }, message: 'بكام؟', can_comment: true, paused: false, takeover: false, optedOut: false, replies: [] });
            await notify([{ ...value(parent), from: { id: '987' } }, value(second)]);
            await notify();
            const rows = await comments();
            if (rows.length !== 2) throw new Error('Expected two trial questions');
            const id = rows.find((q) => q.commentKey === parent).id;
            const pending = rows.find((q) => q.commentKey === second).id;
            if ((await comments(TEST)).length) throw new Error('Managed comment crossed workspace');
            for (const action of ['preview', 'takeover', 'deliver']) {
              if ((await route('/connections/page-feed', { action, id }, 'agent')).detail !== NOT_ALLOWED) throw new Error('Seat could act on a reply');
            }
            const card = page.getByTestId('page-review-' + id).first();
            const row = page.getByTestId('decision-posts.page.question.' + id).first();
            await openToday(page);
            await row.filter({ hasText: 'No matching post' }).waitFor();
            const publish = async () => (await gql(`mutation { createPost(data: { name: "بوست تجربة ${suffix}", listingId: "${listing}", caption: "السعر المعلن: 1500000 جنيه", channel: FB_PAGE, status: PUBLISHED }) { id } }`)).createPost.id;
            const mapPost = (id) => gql(`mutation { updatePost(id: "${id}", data: { externalPostId: "${postKey}" }) { id } }`);
            post = await publish();
            duplicate = await publish();
            await mapPost(post);
            await assert.rejects(mapPost(duplicate), /A duplicate entry was detected/);
            await page.reload();
            await row.filter({ hasText: 'عرض تجربة ' + suffix }).waitFor();
            const context = await row.textContent();
            const time = new Intl.DateTimeFormat('en-US', {
              timeZone: 'Africa/Cairo', month: '2-digit', day: '2-digit', year: 'numeric',
              hour: 'numeric', minute: '2-digit', second: '2-digit',
            }).format(at * 1000);
            if (!['سارة', postKey, time, 'بكام؟'].every((text) => context.includes(text))) throw new Error('Incomplete question context');
            stand.trial.access.engagement = false;
            await card.getByText('Review test reply').press('Enter');
            await card.getByText(/Draft only/).waitFor();
            if (await card.getByText('Approve draft').count()) throw new Error('Approval without reply permission');
            stand.trial.access.engagement = true;
            await card.getByText('Review test reply').click();
            await card.getByText(/The asking price matches/).waitFor();
            if (!(await card.innerText()).includes(parent)) throw new Error('Missing exact nested parent');
            const mapping = (await route('/decisions', { limit: 1000 })).items.find((item) => item.recordId === pending)?.trialReply;
            if (!mapping) throw new Error('Missing pending listing mapping');
            const preview = await route('/connections/page-feed', { action: 'preview', id: pending, mapping });
            stand.trial.parents.get(second).paused = true;
            const paused = await route('/connections/page-feed', { action: 'deliver', id: pending, mapping, revision: preview.revision });
            stand.trial.parents.get(second).paused = false;
            if (!paused.message?.includes('متوقف مؤقتًا') || paused.receipt || stand.trial.access.posts) throw new Error('Expected an explained pause without delivery');
            if (!preview.revision || !preview.text || JSON.stringify(preview).includes('999777')) throw new Error('Missing or unsafe preview');
            await shot(page, 'connections-review-price');
            const approve = card.getByText('Approve draft');
            const cancel = card.getByText('Withdraw approval');
            if (!await card.evaluate((node) => getComputedStyle(node).direction === 'ltr' && node.scrollWidth <= node.clientWidth + 1)) throw new Error('Reply layout overflow');
            await approve.press('Enter');
            await cancel.press('Escape');
            await approve.waitFor();
            if (stand.trial.access.posts || await card.getByText('Test the reply locally').count()) throw new Error('Approval survived cancellation');
            await approve.press('Space');
            stand.trial.parents.get(parent).loseAck = true;
            await card.getByText('Test the reply locally').press('Enter');
            await untilServer('uncertain reply locked', comments, (rows) => rows.find((q) => q.id === id)?.replyState?.startsWith('unknown:'));
            await notify();
            await page.reload();
            await card.getByText('Review test reply').click();
            await card.getByText(/Reply ID/).waitFor();
            const sent = stand.trial.delivered;
            if (sent.length !== 1 || sent[0].parent.id !== parent || sent[0].message !== preview.text || stand.trial.access.posts !== 1 ||
                (await comments()).find((q) => q.id === id)?.replyState !== 'sent:' + sent[0].id) throw new Error('Expected one persisted nested receipt');
            await shot(page, 'connections-replayed');
            await gql(`mutation { updateListing(id: "${listing}", data: { installmentYears: 3 }) { id } }`);
            const stale = await route('/connections/page-feed', { action: 'deliver', id: pending, mapping, revision: preview.revision });
            if (!stale.message?.includes('اتغيّرت') || stand.trial.access.posts !== 1) throw new Error('Changed terms did not invalidate preview');
            const take = page.getByTestId('page-review-' + pending).first();
            await page.reload();
            await take.getByText('Review test reply').press('Enter');
            await take.getByText('Reply myself').press('Enter');
            await untilServer('manual takeover', comments, (rows) => rows.find((q) => q.id === pending)?.replyState === 'manual');
            for (const [verb, state] of [['edited', 'RECHECK'], ['remove', 'REMOVED']]) {
              await notify([{ ...value(second), verb }]);
              const changed = (await comments()).find((q) => q.id === pending);
              if (changed?.status !== state || changed.authorName || stand.trial.access.posts !== 1) throw new Error('Stale comment retained');
            }
            await route('/connections/page-feed', { action: 'revoke', account: 'vivia' });
            await openToday(page);
            await page.getByTestId('trial-start-vivia').first().waitFor({ state: 'visible' });
          } finally {
            const ids = (await comments()).map((q) => q.id);
            if (ids.length) await gql(`mutation { destroyPageComments(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
            if (duplicate) await gql(`mutation { destroyPosts(filter: { id: { eq: "${duplicate}" } }) { id } }`);
            if (post) await gql(`mutation { destroyPosts(filter: { id: { eq: "${post}" } }) { id } }`);
            if (listing) await gql(`mutation { deleteListings(filter: { id: { eq: "${listing}" } }) { id } }`);
            if (property) await gql(`mutation { deleteProperties(filter: { id: { eq: "${property}" } }) { id } }`);
          }
        },
      },
      {
        // The AI card: a wrong key is refused with the provider's words and nothing is saved; the right key turns
        // the card متوصل at once, the form empties, and the variables hold the new address.
        name: 'connections-ai-connect',
        async run({ page }) {
          const stand = await standIn();
          await openConnections(page);
          await page.getByTestId('connections-ai-open').click();
          await page.getByTestId('connections-ai-baseUrl').fill(`${stand.url}/v1`);
          await page.getByTestId('connections-ai-apiKey').fill(BAD_KEY);
          await page.getByTestId('connections-ai-model').fill(MODEL);
          await page.getByTestId('connections-ai-save').click();
          await page.getByText('The provider rejected the key: Incorrect API key provided').first().waitFor({ state: 'visible', timeout: 20000 });
          await chipReads(page, 'ai', 'Disconnected', 2000);
          if ((await variables()).AI_BASE_URL) throw new Error('a refused key still saved AI_BASE_URL');
          await page.getByTestId('connections-ai-apiKey').fill(GOOD_KEY);
          await page.getByTestId('connections-ai-save').click();
          try { await page.getByTestId('connections-ai-apiKey').waitFor({ state: 'detached', timeout: 20000 }); }
          catch { throw new Error('the key field is still on the page 20 s after the save'); }
          await chipReads(page, 'ai', 'Connected', 5000);
          if ((await page.getByTestId('connections').innerText()).includes(GOOD_KEY)) throw new Error('the page shows the key');
          await shot(page, 'connections-ai-connected');
          const saved = await variables();
          if (saved.AI_BASE_URL !== `${stand.url}/v1` || saved.AI_MODEL !== MODEL) throw new Error(`the variables read ${JSON.stringify({ AI_BASE_URL: saved.AI_BASE_URL, AI_MODEL: saved.AI_MODEL })}`);
          // A later check uses the saved key: the route reads the variables, not the form.
          const later = await untilServer('/s/connections to read the AI as connected', () => status('verify'), (answer) => answer.accounts.find((a) => a.account === 'ai')?.state === 'connected');
          if (JSON.stringify(later).includes(GOOD_KEY)) throw new Error('/s/connections answered with the key in it');
          const last = stand.calls.filter((call) => call.path === '/v1/chat/completions').at(-1);
          if (last?.authorization !== `Bearer ${GOOD_KEY}` || JSON.parse(last.body).model !== MODEL) throw new Error(`the last AI call was ${JSON.stringify(last && { authorization: last.authorization, body: last.body })}`);
        },
      },
      {
        // A seat sees the states but no Connect: canConnect false, and a direct POST is refused before the
        // provider is called.
        name: 'connections-seat',
        async run() {
          const stand = await standIn();
          const seat = await status('agent');
          if (seat.canConnect !== false || seat.accounts?.length !== 3) throw new Error(`the salesperson's /s/connections answered ${JSON.stringify(seat)}`);
          if ((await status('verify')).canConnect !== true) throw new Error("the Admin's /s/connections answered canConnect false");
          const before = stand.calls.length;
          const answer = await route('/connections/ai', { baseUrl: `${stand.url}/v1`, apiKey: GOOD_KEY, model: 'seat-model' }, 'agent');
          if (answer.ok !== false || answer.reason !== NOT_ALLOWED) throw new Error(`the salesperson's connect answered ${JSON.stringify(answer)}`);
          if (stand.calls.length !== before) throw new Error('the refused connect still called the provider');
          if ((await variables()).AI_MODEL === 'seat-model') throw new Error("the salesperson's connect saved the model");
        },
      },
      {
        name: 'cleanup-connections',
        async run() {
          await cleanup();
        },
      },
    ],
    { cleanup },
  );
};

// Registers this module's steps with verify.mjs (groups.mjs).
const APP = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'connections',
  order: 188,
  steps: connectionsSteps,
  scope: [
    { glob: '.claude/skills/verify/facebook-provider.mjs', why: 'the local Facebook consent provider' },
    { glob: `${APP}/front-components/facebook-connect.tsx`, why: 'the Page chooser' },
    { glob: `${APP}/logic-functions/facebook-return.logic-function.ts`, why: 'the Facebook consent callback' },
    { glob: '.claude/skills/verify/trial-provider.mjs', why: 'the local approval and delivery server' },
    { glob: `${APP}/front-components/{page-review,trial-session}.tsx`, why: 'the consent and review actions' },
    { glob: `${APP}/front-components/decisions.front-component.tsx`, why: 'review in Today' },
    { glob: `${APP}/command-center/posts/page-question.ts`, why: 'the parent of each reply' },
    { glob: `${APP}/logic-functions/page-comments{,-verify}.logic-function.ts`, why: 'the public Facebook callback' },
    { glob: `${APP}/objects/page-comment.object.ts`, why: 'the private Page comment record' },
    { glob: `${APP}/realtor-line/whatsapp.ts`, why: 'the shared signature and challenge checks' },
    { glob: `${APP}/connections/**`, why: 'the account checks and their states' },
    { glob: `${APP}/logic-functions/connections{,-ai,-page-feed,-daily}.logic-function.ts`, why: 'the الاتصالات routes' },
    { glob: `${APP}/front-components/connections.front-component.tsx`, why: 'the cards' },
    { glob: `${APP}/page-layouts/connections.page-layout.ts`, why: 'the page' },
    { glob: `${APP}/navigation-menu-items/connections.navigation-menu-item.ts`, why: 'its menu entry' },
    { glob: '.claude/skills/verify/connections.mjs', why: 'these steps' },
  ],
};
