import { randomUUID } from 'node:crypto';

import { OURS, TEST, untilServer } from './api.mjs';

const scopes = ['pages_show_list', 'pages_manage_metadata', 'pages_read_engagement', 'pages_read_user_content', 'pages_manage_engagement'];

export const facebookProvider = (app, secret, registerPage) => {
  const codes = new Map();
  const tokens = new Map();
  const provider = {
    redirect: '',
    exchanges: 0,
    accepts: (authorization) => tokens.get(authorization)?.() === true,
    expire: () => tokens.clear(),
    handle(req, res, url, body, send) {
      if (!provider.redirect) return send(403, {});
      const params = url.searchParams;
      if (url.pathname === '/v26.0/dialog/oauth') {
        const state = params.get('state');
        if (!state || params.get('client_id') !== app || params.get('response_type') !== 'code' ||
            params.get('redirect_uri') !== provider.redirect || params.get('scope')?.split(',').sort().join() !== [...scopes].sort().join()) return send(400, {});
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin' });
          return res.end('<main dir="rtl">تجربة محلية<form method="post"><button name="choice" value="yes">موافق</button><button name="choice" value="reply">موافق مع الرد المحلي</button><button name="choice" value="no">رفض</button></form></main>');
        }
        if (req.method !== 'POST' || req.headers.origin !== 'http://' + req.headers.host) return send(403, {});
        const target = new URL(provider.redirect);
        target.searchParams.set('state', state);
        if (body === 'choice=yes' || body === 'choice=reply') {
          const code = randomUUID();
          codes.set(code, { redirect: provider.redirect, reply: body === 'choice=reply' });
          target.searchParams.set('code', code);
        } else target.searchParams.set('error', 'access_denied');
        res.writeHead(303, { Location: target.href });
        return res.end();
      }
      const form = new URLSearchParams(body);
      const code = form.get('code');
      if (req.method !== 'POST' || form.get('client_id') !== app || form.get('client_secret') !== secret ||
          form.get('redirect_uri') !== provider.redirect || !form.get('application') || codes.get(code)?.redirect !== provider.redirect) return send(400, {});
      const { reply } = codes.get(code);
      codes.delete(code);
      provider.exchanges++;
      const token = 'local-grant-' + randomUUID();
      tokens.set('Bearer ' + token, registerPage('Bearer ' + token, form.get('application'), reply));
      return send(200, { access_token: token, token_type: 'bearer' });
    },
  };
  return provider;
};

export const verifyFacebook = async ({ page, SERVER, stand, setVariables, openConnections, route, graphql, signIn, shot, app, secret, pageId }) => {
  const provider = stand.facebook;
  const redirect = SERVER + '/s/facebook-return';
  if (!/^http:\/\/localhost:\d+\/s\/facebook-return$/.test(redirect)) throw new Error('Expected local callback');
  const control = (name) => page.getByTestId('facebook-' + name);
  const api = (action, data = {}, account) => route('/connections/page-feed', { action: 'facebook-' + action, ...data }, account);
  const consent = async (choice) => {
    await control('start').waitFor();
    await control('start').press('Enter');
    const link = control('open');
    await link.waitFor();
    const url = new URL(await link.getAttribute('href'));
    if (url.origin !== stand.url || url.pathname !== '/v26.0/dialog/oauth') throw new Error('Expected local dialog');
    const popup = page.waitForEvent('popup');
    await link.click();
    const tab = await popup;
    try {
      await tab.getByText('موافق', { exact: true }).waitFor();
      if (choice) {
        await tab.getByText(choice, { exact: true }).click();
        await tab.waitForURL((address) => address.origin + address.pathname === redirect);
        await tab.waitForLoadState();
      }
    } finally { await tab.close(); }
    return url.searchParams.get('state');
  };
  const pending = async (workspace) => (await graphql(workspace, '{ facebookConsents { edges { node { id } } } }')).facebookConsents.edges;
  if ((await pending(OURS)).length || (await pending(TEST)).length) throw new Error('Expected disposable consent stores');
  const check = () => route('/connections/page-feed');
  const connected = (answer) => answer.pageId === pageId && ['available', 'subscribed'].includes(answer.state) &&
    answer.replyMissing.includes('pages_manage_engagement');
  const card = page.getByTestId('connection-meta');
  const checkCard = async (state, reply) => {
    const feed = card.getByTestId('connection-feed');
    await feed.getByTestId(state === 'available' ? 'connections-feed-subscribe' : 'connections-feed-confirmed').waitFor();
    await card.getByText(reply ? /Test session active/ : /Check page permissions and the comment subscription in Connections/).waitFor();
    const text = await feed.innerText();
    if (!text.includes(pageId) || text.includes('pages_manage_engagement') === reply) throw new Error('Incorrect Page or reply permission after consent');
    if (await card.getByTestId('trial-start-page').count() || await card.getByTestId('trial-revoke-page').count()) throw new Error('Stale Page controls after consent');
  };
  const connect = async (reply = false) => {
    const challenge = await consent(reply ? 'موافق مع الرد المحلي' : 'موافق');
    await control('pages').press('Enter');
    const option = control('page-' + pageId);
    await option.waitFor();
    if (!(await option.innerText()).includes(pageId)) throw new Error('Missing selected Page identity');
    if (!(await option.evaluate((node) => getComputedStyle(node).direction === 'ltr' && node.scrollWidth <= node.clientWidth + 1))) throw new Error('Page choice overflow or direction');
    await option.press('Space');
    await shot(page, 'facebook-managed-page');
    await control('confirm').press('Enter');
    await control('status').filter({ hasText: 'Saved the connection for page' }).waitFor();
    const saved = await untilServer('saved Facebook access', check, reply
      ? (answer) => answer.pageId === pageId && answer.state === 'subscribed' && !answer.replyMissing.length
      : connected);
    await control('start').waitFor({ timeout: 30000 });
    await checkCard(saved.state, reply);
    await page.reload();
    if (saved.state === 'available') await page.getByTestId('connections-feed-subscribe').press('Enter');
    await page.getByTestId('connections-feed-confirmed').waitFor();
    if (!reply) await page.getByTestId('connection-feed').getByText(/pages_manage_engagement/).waitFor();
    await checkCard('subscribed', reply);
    if ((await api('confirm', { challenge, pageId })).done) throw new Error('Duplicate completion');
    if ((await page.locator('body').innerText()).includes('local-grant-')) throw new Error('Visible credential');
    return challenge;
  };
  const size = page.viewportSize();
  let owned;
  try {
    await setVariables({ FB_GRAPH_URL: '', TEST_CONNECTION_ORIGIN: '', FB_COMMENTS_APP_ID: app, FB_PAGE_ID: pageId,
      FB_COMMENTS_APP_SECRET: secret, FB_COMMENTS_USER_TOKEN: '', FB_PAGE_TOKEN: '', FB_COMMENTS_REDIRECT_URI: 'https://workspace.example.invalid/s/facebook-return' });
    await openConnections(page);
    await control('start').click();
    await control('open').waitFor();
    const created = await pending(OURS);
    if (created.length !== 1) throw new Error('Expected one consent');
    owned = created[0].node.id;
    const official = new URL(await control('open').getAttribute('href'));
    if (official.origin !== 'https://www.facebook.com' || official.pathname !== '/v26.0/dialog/oauth' ||
        official.searchParams.get('client_id') !== app || official.href.includes(secret)) throw new Error('Incorrect provider entry');
    await control('cancel').press('Escape');
    await control('start').waitFor();
    provider.redirect = redirect;
    await setVariables({ FB_GRAPH_URL: stand.url, TEST_CONNECTION_ORIGIN: stand.url, FB_COMMENTS_REDIRECT_URI: redirect });
    if (size) await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await control('setup').filter({ hasText: 'Local simulation' }).waitFor();
    const challenge = await connect();
    if ((await pending(OURS)).length !== 1 || (await pending(TEST)).length) throw new Error('Consent isolation failed');
    for (const action of ['start', 'pages', 'confirm', 'cancel']) {
      const refused = await api(action, { challenge, pageId }, 'agent');
      if (refused.detail !== 'التوصيل لصاحب الحساب بس') throw new Error('Restricted seat could change Facebook access');
    }
    const response = await fetch(SERVER + '/graphql', {
      method: 'POST', headers: { Authorization: 'Bearer ' + await signIn('agent'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '{ facebookConsents { edges { node { id sealedConsent } } } }' }),
    });
    const result = await response.json();
    if (!response.ok || !(result.data?.facebookConsents?.edges?.length === 0 ||
        (!result.data?.facebookConsents && result.errors?.length && result.errors.every((e) =>
          [e.extensions?.code, e.extensions?.subCode].includes('PERMISSION_DENIED'))))) throw new Error('Seat could access pending consent');
    for (const choice of [null, 'رفض', 'موافق']) {
      const attempt = await consent(choice);
      if (choice === 'موافق') {
        if (!(await api('pages', { challenge: attempt })).pages?.length) throw new Error('Expected managed Page');
        if ((await api('confirm', { challenge: attempt, pageId: '1' })).done) throw new Error('Wrong Page accepted');
      } else if ((await api('pages', { challenge: attempt })).pages?.length) throw new Error('Consent missing');
      await control('cancel').click();
      await control('status').filter({ hasText: 'Connection cancelled' }).waitFor();
      if ((await api('confirm', { challenge: attempt, pageId })).done) throw new Error('Cancelled consent accepted');
      if (!connected(await check())) throw new Error('Previous grant lost');
      await checkCard('subscribed', false);
    }
    provider.expire();
    await page.getByTestId('connections-recheck').click();
    await untilServer('revoked grant', check, { state: 'reconnect' });
    await control('start').waitFor();
    const health = async () => (await route('/connections/page-feed', { action: 'health' })).health.find((item) => item.account === 'page');
    if (!(await health()).warning) throw new Error('Expired grant still healthy');
    await card.getByText(/Reconnect the page in Connections/).waitFor();
    await card.getByTestId('connection-feed').getByText(/Facebook denied access to page/).waitFor();
    await connect(true);
    const current = await health();
    if (!current.managed || !current.lastAlive || current.warning) throw new Error('Missing saved reply grant after reload');
    if (provider.exchanges !== 3) throw new Error('Unexpected token exchange count');
  } finally {
    provider.redirect = '';
    if (owned) await graphql(OURS, 'mutation { destroyFacebookConsents(filter: { id: { eq: "' + owned + '" } }) { id } }');
    if ((await pending(OURS)).length) throw new Error('Consent cleanup failed');
    if (size) {
      await page.setViewportSize(size);
      await page.reload();
    }
  }
};
