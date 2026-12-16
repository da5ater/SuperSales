#!/usr/bin/env node
// The catch-up page for dopay-cms: same index.html and data shape as server.mjs (alameen), but the app is the
// dopay-cms panel (apps/web on WEB, its /api proxied to the API). /open signs the tab's user in through the
// panel's own /api/auth/login and hands the page the dopay_sid cookie to set (cookies ignore the port).
//   STATE (default ~/.claude/orchestrate/dopay-cms/current), REPO (the checkout the stack runs), WEB, VIEWER_PORT
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const STATE = process.env.STATE ?? join(process.env.HOME, '.claude/orchestrate/dopay-cms/current');
const REPO = process.env.REPO;
const WEB = process.env.WEB ?? 'http://localhost:3931';
const PORT = Number(process.env.VIEWER_PORT ?? 3991);
const PASSWORDS = { 'admin@dopay.test': 'dopay-admin-local', 'editor@dopay.test': 'dopay-editor-local', 'author@dopay.test': 'dopay-author-local' };
const NOTES = join(STATE, 'notes'), TABS = join(STATE, 'tabs.json'), SEEN = join(STATE, 'seen.json');
mkdirSync(NOTES, { recursive: true });

const signIn = async (email) => {
  if (!PASSWORDS[email]) throw new Error(`${email} is not a seeded login`);
  const res = await fetch(`${WEB}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORDS[email] }) });
  const sid = (res.headers.getSetCookie?.() ?? []).map((c) => c.match(/^dopay_sid=([^;]+)/)?.[1]).find(Boolean);
  if (!res.ok || !sid) throw new Error(`login ${email} -> ${res.status}`);
  return { cookie: `dopay_sid=${sid}` };
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.mp4': 'video/mp4' };
const send = (res, status, type, body) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
const json = (res, status, value) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(value));
const readBody = async (req) => { let b = ''; for await (const c of req) { b += c; if (b.length > 1e6) throw new Error('body too large'); } return b; };
const KEY = /^[A-Za-z0-9_.-]{1,80}$/;
const readSeen = () => (existsSync(SEEN) ? JSON.parse(readFileSync(SEEN, 'utf8')) : {});
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8' }).trim();

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === '/ping') return json(res, 200, {});
    if (url.pathname === '/' || url.pathname === '/index.html') return send(res, 200, TYPES['.html'], readFileSync(join(HERE, 'index.html')));
    if (url.pathname === '/tabs.json') return send(res, 200, TYPES['.json'], existsSync(TABS) ? readFileSync(TABS) : '[]');
    if (url.pathname === '/glossary.json') { const g = join(STATE, 'glossary.json'); return send(res, 200, TYPES['.json'], existsSync(g) ? readFileSync(g) : '{}'); }
    if (url.pathname === '/build') return json(res, 200, { branch: git('rev-parse', '--abbrev-ref', 'HEAD'), sha: git('rev-parse', '--short', 'HEAD'), subject: git('log', '-1', '--format=%s'), date: git('log', '-1', '--format=%cI'), front: WEB, home: { user: 'admin@dopay.test', path: '/admin' } });
    if (url.pathname === '/seen') return json(res, 200, readSeen());
    if (url.pathname.startsWith('/seen/') && req.method === 'POST') {
      const key = decodeURIComponent(url.pathname.slice(6));
      if (!KEY.test(key)) return json(res, 400, { error: 'bad key' });
      const seen = readSeen(); seen[key] ??= new Date().toISOString(); writeFileSync(SEEN, `${JSON.stringify(seen, null, 2)}\n`);
      return json(res, 200, seen);
    }
    if (url.pathname === '/open' && req.method === 'POST') {
      const { user, path } = JSON.parse(await readBody(req));
      if (typeof path !== 'string' || !path.startsWith('/')) return json(res, 400, { error: 'path must start with /' });
      return json(res, 200, { src: `${WEB}${path}`, path, user, tokens: await signIn(user) });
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
        return json(res, 200, { saved: true });
      }
      return send(res, 200, TYPES['.txt'], existsSync(file) ? readFileSync(file, 'utf8') : '');
    }
    send(res, 404, TYPES['.txt'], 'not found');
  } catch (error) { console.error(error); json(res, 500, { error: String(error.message ?? error) }); }
}).listen(PORT, '127.0.0.1', () => console.log(`dopay-cms catch-up: http://localhost:${PORT}/ (app ${WEB})`));
