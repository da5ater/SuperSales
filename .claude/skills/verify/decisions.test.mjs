import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { stableRankedHeights } from './decisions.mjs';

test('ranked heights require one stable visible row per key in the active list', async () => {
  const { window } = new JSDOM('<div data-testid="today-board"><div data-testid="decision-a"></div></div>', { runScripts: 'outside-only' });
  const measure = window.eval('(' + stableRankedHeights.toString() + ')');
  const list = window.document.body.firstChild;
  const a = list.firstChild;
  a.getBoundingClientRect = () => ({ width: 100, height: 20, y: 80 });
  const b = a.cloneNode();
  b.dataset.testid = 'decision-b';
  b.getBoundingClientRect = () => ({ width: 100, height: 20, y: 30 });
  list.append(b);
  const read = (change = () => {}) => {
    window.requestAnimationFrame = (frame) => { change(); frame(); };
    return measure(['a', 'b']);
  };
  assert.equal(await read(), false);
  list.dataset.testid = 'today-list';
  assert.deepEqual(Array.from(await read()), [80, 30]);
  assert.equal(await read(() => { a.style.visibility = 'hidden'; }), false);
  a.style.visibility = 'visible';
  assert.equal(await read(() => { list.append(a.cloneNode()); }), false);
  list.lastChild.remove();
  assert.equal(await read(() => { b.getBoundingClientRect = () => ({ width: 100, height: 20, y: 35 }); }), false);
  assert.equal(await read(() => { list.remove(); }), false);
  window.close();
});
