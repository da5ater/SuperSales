#!/usr/bin/env node
// The catch-up page for HRIS (dopay People) on the shared staging site. Same index.html and data shape as server.mjs,
// but there is no local stack: the app is staging, served through a proxy on APP_PORT so it runs on localhost beside the
// page (same site, so its sign-in cookie sticks inside the frame). Nobody is signed in automatically: the person signs in
// once inside the frame with the testing guide's demo logins.
// The proxy enforces the staging rules it can: it refuses the calls that reach real people (employee invite, SMS).
//   STATE (default ~/.claude/orchestrate/hris/current), VIEWER_PORT (3992), APP_PORT (3993), UPSTREAM (staging)
import { spawn } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const STATE = process.env.STATE ?? join(process.env.HOME, '.claude/orchestrate/hris/current');
const PORT = Number(process.env.VIEWER_PORT ?? 3992);
const APP_PORT = Number(process.env.APP_PORT ?? 3993);
const UPSTREAM = new URL(process.env.UPSTREAM ?? 'https://dfb-test.dopay.com');
const APP = `http://localhost:${APP_PORT}`;
const NOTES = join(STATE, 'notes'), TABS = join(STATE, 'tabs.json'), SEEN = join(STATE, 'seen.json'), BLOCKED = join(STATE, 'blocked.log');
mkdirSync(NOTES, { recursive: true });

// Calls that send something to a real phone or inbox. Demo numbers are made up, so these would text strangers.
const REFUSE = [/\/employee_access\/invite\b/i, /\/beneficiaries\/[^/]+\/sms\b/i, /resend/i, /\/invit(e|ation)s?$/i];

const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml' };
const send = (res, status, type, body) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
const json = (res, status, value) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(value));
const readBody = async (req) => { let b = ''; for await (const c of req) { b += c; if (b.length > 1e6) throw new Error('body too large'); } return b; };
const KEY = /^[A-Za-z0-9_.-]{1,80}$/;
const readSeen = () => (existsSync(SEEN) ? JSON.parse(readFileSync(SEEN, 'utf8')) : {});

// Review state goes back to the ledger (bin/ledger.mjs) when CATCH_UP_PROJECT is set: a card whose steps are all opened
// is seen, and a note is a note, so every machine shares it. keymap.json comes from bin/export-state.mjs.
const LEDGER = join(HERE, '../bin/ledger.mjs');
const keymap = () => { try { return JSON.parse(readFileSync(join(STATE, 'keymap.json'), 'utf8')); } catch { return {}; } };
const toLedger = (kind, key, pick, text) => {
  if (!process.env.CATCH_UP_PROJECT) return;
  const km = keymap(); const slug = km[key]; if (!slug) return;
  if (!pick(Object.keys(km).filter((k) => km[k] === slug))) return;
  spawn(process.execPath, [LEDGER, kind, slug, ...(text ? [text] : []), '--project', process.env.CATCH_UP_PROJECT], { detached: true, stdio: 'ignore' }).unref();
};
const noteTimers = new Map();

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === '/ping') return json(res, 200, {});
    if (url.pathname === '/' || url.pathname === '/index.html') return send(res, 200, TYPES['.html'], readFileSync(join(HERE, 'index.html'), 'utf8').replace(/<title>[^<]*<\/title>/, '<title>HRIS catch-up</title>'));
    if (url.pathname === '/tabs.json') return send(res, 200, TYPES['.json'], existsSync(TABS) ? readFileSync(TABS) : '[]');
    if (url.pathname === '/glossary.json') { const g = join(STATE, 'glossary.json'); return send(res, 200, TYPES['.json'], existsSync(g) ? readFileSync(g) : '{}'); }
    if (url.pathname === '/build') return json(res, 200, { branch: 'staging', sha: UPSTREAM.host, date: new Date().toISOString(), front: APP, autoSignIn: false, home: { user: 'you sign in', path: '/signin?hris=true' } });
    if (url.pathname === '/seen') return json(res, 200, readSeen());
    if (url.pathname.startsWith('/seen/') && req.method === 'POST') {
      const key = decodeURIComponent(url.pathname.slice(6));
      if (!KEY.test(key)) return json(res, 400, { error: 'bad key' });
      const seen = readSeen(); const fresh = !seen[key]; seen[key] ??= new Date().toISOString(); writeFileSync(SEEN, `${JSON.stringify(seen, null, 2)}\n`);
      if (fresh) toLedger('seen', key, (keys) => keys.every((k) => seen[k]));
      return json(res, 200, seen);
    }
    if (url.pathname === '/open' && req.method === 'POST') {
      const { user, path } = JSON.parse(await readBody(req));
      if (typeof path !== 'string' || !path.startsWith('/')) return json(res, 400, { error: 'path must start with /' });
      return json(res, 200, { src: `${APP}${path}`, path, user, tokens: null });
    }
    if (url.pathname.startsWith('/evidence/')) {
      const root = join(STATE, 'evidence');
      const file = normalize(join(root, decodeURIComponent(url.pathname.slice(10))));
      if (!file.startsWith(root + '/') || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, TYPES['.txt'], 'not found');
      return send(res, 200, TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file));
    }
    if (url.pathname.startsWith('/notes/')) {
      const key = decodeURIComponent(url.pathname.slice(7));
      if (!KEY.test(key)) return json(res, 400, { error: 'bad note key' });
      const file = join(NOTES, `${key}.md`);
      if (req.method === 'PUT') {
        const text = await readBody(req);
        if (text.trim()) writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`); else if (existsSync(file)) unlinkSync(file);
        if (text.trim()) { clearTimeout(noteTimers.get(key)); noteTimers.set(key, setTimeout(() => toLedger('note', key, () => true, text.trim()), 5000)); }
        return json(res, 200, { saved: true });
      }
      return send(res, 200, TYPES['.txt'], existsSync(file) ? readFileSync(file, 'utf8') : '');
    }
    send(res, 404, TYPES['.txt'], 'not found');
  } catch (error) { console.error(error); json(res, 500, { error: String(error.message ?? error) }); }
}).listen(PORT, '127.0.0.1', () => console.log(`hris catch-up: http://localhost:${PORT}/ (app ${APP} -> ${UPSTREAM.origin})`));

// The proxy: staging, byte for byte, on localhost. Host, Origin and Referer point at staging; cookies lose their Domain
// so they land on localhost; redirects to staging come back to the proxy.
const local = (v) => String(v).split(UPSTREAM.origin).join(APP);
const remote = (v) => String(v).split(APP).join(UPSTREAM.origin);
createServer((req, res) => {
  const path = req.url ?? '/';
  if (req.method !== 'GET' && REFUSE.some((r) => r.test(path.split('?')[0]))) {
    appendFileSync(BLOCKED, `${new Date().toISOString()} ${req.method} ${path}\n`);
    res.writeHead(403, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ message: 'Refused by the catch-up proxy: this would send an invite or SMS to a real number (staging rule 1).' }));
  }
  const headers = { ...req.headers, host: UPSTREAM.host };
  for (const h of ['origin', 'referer']) if (headers[h]) headers[h] = remote(headers[h]);
  const out = (UPSTREAM.protocol === 'https:' ? httpsRequest : httpRequest)({ host: UPSTREAM.hostname, port: UPSTREAM.port || 443, method: req.method, path, headers }, (up) => {
    const h = { ...up.headers };
    if (h.location) h.location = local(h.location);
    if (h['set-cookie']) h['set-cookie'] = h['set-cookie'].map((c) => c.replace(/;\s*Domain=[^;]*/i, ''));
    delete h['strict-transport-security'];
    res.writeHead(up.statusCode ?? 502, h);
    up.pipe(res);
  });
  out.on('error', (e) => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end(`staging unreachable: ${e.message}`); });
  req.pipe(out);
}).listen(APP_PORT, '127.0.0.1', () => console.log(`hris app proxy: ${APP} -> ${UPSTREAM.origin}, refusing invites and SMS`));
