#!/usr/bin/env node
// Current-build viewer. Serves index.html on VIEWER_PORT (3990) and:
//   GET  /tabs.json          STATE/tabs.json as it is on disk now (open.sh fills it from merged PRs: sync-tabs.mjs)
//   POST /open               { user, path } -> signs that user in again (Twenty's `tokenPair` cookie, which the
//                            front on 3901 reads: cookies ignore the port), resolves {view:…}/{page:…} in the path,
//                            returns { src, path, user, tokens }; the page sets the tokenPair cookie from tokens
//   GET  /evidence/…         files under evidence/, for tabs with "url"
//   GET/PUT /notes/<key>     one tab's notes, notes/<key>.md (key = <piece>-<n>)
//   GET  /build              the commit this stack runs
// Started by open.sh. REPO is the current-build worktree; STATE (default ~/.claude/orchestrate/alameen/current) holds
// tabs.json, seen.json, notes/, evidence/ and run/. Code lives here, data lives there.
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ALAMEEN = process.env.ALAMEEN ?? join(process.env.HOME, 'Personal/alameen');
const REPO = process.env.REPO ?? join(ALAMEEN, '.claude/worktrees/current');
const STATE = process.env.STATE ?? join(process.env.HOME, '.claude/orchestrate/alameen/current');
const DEV = join(REPO, 'alameen/dev');
const PORT = Number(process.env.VIEWER_PORT ?? 3990);
const env = Object.fromEntries(
  readFileSync(join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)),
);
const SERVER = `http://localhost:${env.SERVER_PORT}`;
const FRONT = `http://localhost:${env.FRONT_PORT}`;
const NOTES = join(STATE, 'notes');
mkdirSync(NOTES, { recursive: true });

// Every login in accounts.json, by email.
const accounts = Object.fromEntries(
  Object.values(JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')))
    .flatMap((workspace) => Object.values(workspace))
    .filter((person) => person && person.email)
    .map((person) => [person.email, person]),
);

const call = async (endpoint, token, query, variables) => {
  const res = await fetch(`${SERVER}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join(' | '));
  return body.data;
};

// A fresh session every click: login token from the password, then the token pair the front keeps in a cookie.
const signIn = async (email) => {
  const person = accounts[email];
  if (!person) throw new Error(`${email} is not a login in alameen/dev/accounts.json`);
  const { getLoginTokenFromCredentials } = await call('metadata', null,
    'mutation($e: String!, $p: String!, $o: String!) { getLoginTokenFromCredentials(email: $e, password: $p, origin: $o) { loginToken { token } } }',
    { e: person.email, p: person.password, o: FRONT });
  const { getAuthTokensFromLoginToken } = await call('metadata', null,
    'mutation($t: String!, $o: String!) { getAuthTokensFromLoginToken(loginToken: $t, origin: $o) { tokens { accessOrWorkspaceAgnosticToken { token expiresAt } refreshToken { token expiresAt } } } }',
    { t: getLoginTokenFromCredentials.loginToken.token, o: FRONT });
  return getAuthTokensFromLoginToken.tokens;
};

// View and page ids change on every wipe, so tabs name them: {view:المكاتب}, {page:اليوم}. Looked up with the
// signed-in user's own token, so a view only that user can see still resolves.
const resolvePath = async (path, token) => {
  const wanted = [...path.matchAll(/\{(view|page):([^}]+)\}/g)];
  if (!wanted.length) return path;
  const data = await call('metadata', token, '{ getViews { id name } getPageLayouts { id name } }');
  const lists = { view: data.getViews, page: data.getPageLayouts };
  let out = path;
  for (const [token_, kind, name] of wanted) {
    const found = lists[kind].find((item) => item.name === name);
    if (!found) throw new Error(`no ${kind} named "${name}" on this stack`);
    out = out.replace(token_, found.id);
  }
  return out;
};

const buildInfo = () => {
  const git = (...args) => execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8' }).trim();
  return { sha: git('rev-parse', '--short', 'HEAD'), subject: git('log', '-1', '--format=%s'), date: git('log', '-1', '--format=%cI'), front: FRONT };
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.webm': 'video/webm', '.mp4': 'video/mp4', '.gif': 'image/gif' };
const send = (res, status, type, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
};
const json = (res, status, value, headers) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(value), headers);
const readBody = async (req) => {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1_000_000) throw new Error('body too large');
  }
  return body;
};
const NOTE_KEY = /^[A-Za-z0-9_.-]{1,80}$/;

// What Mohamed has opened: { "<piece>-<n>": "<first opened, ISO>" }. A change he opened is stale and leaves the strip.
const TABS = join(STATE, 'tabs.json');
const SEEN = join(STATE, 'seen.json');
const readSeen = () => (existsSync(SEEN) ? JSON.parse(readFileSync(SEEN, 'utf8')) : {});
const markSeen = (key) => {
  const seen = readSeen();
  if (!seen[key]) {
    seen[key] = new Date().toISOString();
    writeFileSync(SEEN, `${JSON.stringify(seen, null, 2)}\n`);
    toLedger('seen', key, (slug, keys) => keys.every((k) => seen[k]) && [slug]);
  }
  return seen;
};
// The ledger is the one record of review state (bin/ledger.mjs). When CATCH_UP_PROJECT is set, a card whose tabs are all
// opened is written there as seen, and a note as a note, so every other machine sees it. keymap.json comes from bin/export-state.mjs.
const LEDGER = join(HERE, '../bin/ledger.mjs');
const keymap = () => { try { return JSON.parse(readFileSync(join(STATE, 'keymap.json'), 'utf8')); } catch { return {}; } };
const toLedger = (kind, key, pick, text) => {
  if (!process.env.CATCH_UP_PROJECT) return;
  const km = keymap(); const slug = km[key]; if (!slug) return;
  const keys = Object.keys(km).filter((k) => km[k] === slug);
  if (!pick(slug, keys)) return;
  spawn(process.execPath, [LEDGER, kind, slug, ...(text ? [text] : []), '--project', process.env.CATCH_UP_PROJECT], { detached: true, stdio: 'ignore' }).unref();
};
const noteTimers = new Map();

// Idle auto-stop: the page pings while it is visible and focused (the app's frame counts as focus). No ping and no
// request for IDLE_MINUTES stops the stack (close.sh) and this server, so a forgotten tab doesn't hold ~2 GB all day.
const IDLE_MS = Number(process.env.IDLE_MINUTES ?? 60) * 60_000;
let lastActivity = Date.now();
setInterval(() => {
  if (Date.now() - lastActivity < IDLE_MS) return;
  console.log(`${new Date().toISOString()} idle for ${IDLE_MS / 60_000} min: stopping the current-build stack`);
  spawn(process.env.CLOSE_CMD ?? join(HERE, '../projects/alameen/close.sh'), [], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => process.exit(0), 500);
}, 30_000).unref();

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  lastActivity = Date.now();
  try {
    if (url.pathname === '/ping') return json(res, 200, { idleStopMinutes: IDLE_MS / 60_000 });
    if (url.pathname === '/seen' && req.method === 'GET') return json(res, 200, readSeen());
    if (url.pathname.startsWith('/seen/') && req.method === 'POST') {
      const key = decodeURIComponent(url.pathname.slice('/seen/'.length));
      if (!NOTE_KEY.test(key)) return json(res, 400, { error: 'bad key' });
      return json(res, 200, markSeen(key));
    }
    if (url.pathname === '/' || url.pathname === '/index.html') return send(res, 200, TYPES['.html'], readFileSync(join(HERE, 'index.html')));
    if (url.pathname === '/tabs.json') return send(res, 200, TYPES['.json'], existsSync(TABS) ? readFileSync(TABS) : '[]');
    if (url.pathname === '/glossary.json') { const g = join(STATE, 'glossary.json'); return send(res, 200, TYPES['.json'], existsSync(g) ? readFileSync(g) : '{}'); }
    if (url.pathname === '/build') return json(res, 200, buildInfo());
    if (url.pathname === '/open' && req.method === 'POST') {
      const { user, path } = JSON.parse(await readBody(req));
      if (typeof path !== 'string' || !path.startsWith('/')) return json(res, 400, { error: 'path must start with /' });
      const tokens = await signIn(user);
      const resolved = await resolvePath(path, tokens.accessOrWorkspaceAgnosticToken.token);
      // The page sets the cookie itself, right before it navigates, so a slower earlier sign-in can't overwrite a later one.
      return json(res, 200, { src: `${FRONT}${resolved}`, path: resolved, user, tokens });
    }
    if (url.pathname.startsWith('/evidence/')) {
      const root = join(STATE, 'evidence');
      const file = normalize(join(root, decodeURIComponent(url.pathname.slice('/evidence/'.length))));
      if (!file.startsWith(root + '/') || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, TYPES['.txt'], 'not found');
      return send(res, 200, TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file));
    }
    if (url.pathname.startsWith('/notes/')) {
      const key = decodeURIComponent(url.pathname.slice('/notes/'.length));
      if (!NOTE_KEY.test(key)) return json(res, 400, { error: 'bad note key' });
      const file = join(NOTES, `${key}.md`);
      if (req.method === 'PUT') {
        const text = await readBody(req);
        if (text.trim()) {
          writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`);
          clearTimeout(noteTimers.get(key)); // one ledger note per pause in typing, not one per keystroke
          noteTimers.set(key, setTimeout(() => toLedger('note', key, () => true, text.trim()), 5000));
        }
        else if (existsSync(file)) unlinkSync(file);
        return json(res, 200, { saved: true });
      }
      return send(res, 200, TYPES['.txt'], existsSync(file) ? readFileSync(file, 'utf8') : '');
    }
    send(res, 404, TYPES['.txt'], 'not found');
  } catch (error) {
    console.error(error);
    json(res, 500, { error: String(error.message ?? error) });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`current-build viewer: http://localhost:${PORT}/  (front ${FRONT}, server ${SERVER})`));
