#!/usr/bin/env node
// Prototype server for the three card forms: static page plus a ledger API over a sample store (type "dir", no network).
//   LEDGER=<dir> PORT=3200 node server.mjs
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendEvent, readEvents, fold } from '../../bin/lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.LEDGER ?? join(HERE, '.sample-ledger');
mkdirSync(ROOT, { recursive: true });
const cards = JSON.parse(readFileSync(join(HERE, '../../examples/cards.json'), 'utf8'));
const state = () => {
  const st = fold(readEvents(ROOT));
  return cards.map((c) => { const s = st.cards.get(c.slug); return { ...c, seen: s?.seen ?? null, verdict: s?.verdict ?? null, notes: s?.notes ?? [], readMinutes: Math.round(((s?.readSeconds ?? 0) / 60) * 10) / 10 }; });
};
createServer((req, res) => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) return send(200, readFileSync(join(HERE, 'index.html'), 'utf8'), 'text/html; charset=utf-8');
  if (req.method === 'GET' && req.url === '/api/cards') return send(200, state());
  if (req.method === 'POST' && req.url === '/api/event') {
    let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
      const e = JSON.parse(b);
      if (!['seen', 'verdict', 'note', 'read'].includes(e.k) || !cards.some((c) => c.slug === e.c)) return send(400, { error: 'bad event' });
      process.env.CATCH_UP_BY ||= 'prototype-page';
      appendEvent(ROOT, e); send(200, state());
    }); return;
  }
  send(404, { error: 'not found' });
}).listen(Number(process.env.PORT ?? 3200), () => console.log(`forms on http://localhost:${process.env.PORT ?? 3200}/  ledger ${ROOT}`));
