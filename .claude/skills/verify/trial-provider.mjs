import { randomBytes } from 'node:crypto';

const nonce = () => randomBytes(16).toString('hex');
const scopes = ['pages_show_list', 'pages_manage_metadata', 'pages_read_engagement', 'pages_read_user_content', 'pages_manage_engagement'];

// A local consent authority and a nested destination. No forwarding or external client.
export const trialProvider = (page, app, pageToken, readToken) => {
  const challenges = new Map();
  const sessions = new Map();
  const parents = new Map();
  const delivered = [];
  const access = { appFeed: true, moderate: true, engagement: true, revoked: false, expiresIn: 30, posts: 0 };
  const active = (session) => !!session && !session.revoked && !access.revoked && session.expires > Date.now();
  const signedIn = (auth) => {
    const session = sessions.get(auth);
    return session?.account === 'page' && session.reply && active(session);
  };
  const handle = (req, res, url, body, send) => {
    const path = url.pathname;
    const auth = req.headers.authorization;
    if (path.startsWith('/trial/consent/')) {
      const challenge = challenges.get(path.split('/').at(-1));
      if (!challenge || challenge.until <= Date.now()) return send(403, {});
      const confirmed = req.method === 'POST';
      if (confirmed) {
        if (req.headers.origin !== 'http://' + req.headers.host) return send(403, {});
        challenge.approved = true;
        res.setHeader('Set-Cookie', 'trial_' + challenge.account + '=' + challenge.browser + '; HttpOnly; SameSite=Strict; Path=/trial/consent/; Max-Age=2592000');
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin',
        'Content-Security-Policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'" });
      const label = challenge.account === 'page' ? 'صفحة ' + page + ' · ' + scopes.join(' · ') : 'فيفيا';
      res.end('<main dir="rtl"><h1>تجربة محلية</h1>' + label + (confirmed ? '<p>تمت الموافقة</p>' : '<form method="post"><button>موافق</button></form>') + '</main>');
      return;
    }
    if (path.startsWith('/trial/')) {
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return send(403, {});
      let data;
      try { data = JSON.parse(body); } catch { return send(400, {}); }
      const { account, application, caller } = data;
      if (data.app !== app || data.page !== page || !application || !['page', 'vivia'].includes(account)) return send(403, {});
      if (path === '/trial/start') {
        if (!caller || JSON.stringify(data.scopes) !== JSON.stringify(account === 'page' ? scopes : [])) return send(403, {});
        const challenge = nonce();
        challenges.set(challenge, { application, caller, account, browser: nonce(), until: Date.now() + 120000 });
        return send(200, { challenge });
      }
      if (path === '/trial/exchange') {
        const challenge = challenges.get(data.challenge);
        if (!challenge?.approved || challenge.until <= Date.now() || challenge.application !== application ||
            challenge.caller !== caller || challenge.account !== account) return send(200, {});
        challenges.delete(data.challenge);
        const session = 'trial-' + nonce();
        sessions.set('Bearer ' + session, { application, account, reply: account === 'page', browser: challenge.browser, expires: Date.now() + access.expiresIn * 86400000 });
        return send(200, { session, appFeed: access.appFeed });
      }
      const session = sessions.get(auth);
      if (!session && path === '/trial/revoke' && /^Bearer trial-[a-f0-9]{32}$/.test(auth)) return send(200, { revoked: true });
      if (!session || session.account !== account || session.application !== application) return send(403, {});
      if (path === '/trial/revoke') {
        session.revoked = true;
        return send(200, { revoked: true });
      }
      if (path !== '/trial/health') return send(404, {});
      if (active(session)) session.lastAlive = new Date().toISOString();
      return send(200, { active: active(session), appFeed: access.appFeed, expires: session.expires, lastAlive: session.lastAlive });
    }
    const [, , id, edge] = path.split('/');
    const parent = parents.get(id);
    const canRead = auth === 'Bearer ' + pageToken || (req.method === 'GET' && auth === 'Bearer ' + readToken);
    if (!parent || !canRead || !access.appFeed || access.revoked) return send(403, {});
    if (!edge) return send(200, { ...parent, replies: undefined });
    if (edge !== 'comments') return send(404, {});
    if (req.method === 'GET') return send(200, { data: parent.replies, complete: true });
    if (req.method !== 'POST' || !access.moderate || !access.engagement) return send(403, {});
    access.posts++;
    const form = new URLSearchParams(body);
    if (parent.replies.length || !parent.can_comment || parent.takeover || parent.paused || parent.optedOut) return send(409, {});
    const reply = { id: id.split('_').at(-1) + '_' + (delivered.length + 1), parent: { id }, from: { id: page },
      requestId: form.get('requestId'), message: form.get('message') };
    parent.replies.push(reply);
    delivered.push(reply);
    if (parent.loseAck) return res.destroy();
    return send(200, reply);
  };
  const registerPage = (authorization, application, reply) => {
    const session = { account: 'page', application, reply, expires: Date.now() + access.expiresIn * 86400000 };
    sessions.set(authorization, session);
    return () => active(session) && sessions.has(authorization);
  };
  return { handle, registerPage, signedIn, parents, delivered, access, forgetSessions: () => sessions.clear(),
    expire: () => { for (const session of sessions.values()) session.expires = Date.now() - 1; } };
};
