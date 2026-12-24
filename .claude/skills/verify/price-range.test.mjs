import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';

const app = fileURLToPath(new URL('../../../packages/twenty-apps/alameen/', import.meta.url));
const script = buildSync({
  absWorkingDir: app,
  stdin: { resolveDir: app, contents: `
    import React, { act } from 'react';
    import { createRoot } from 'react-dom/client';
    import PriceSources from 'src/front-components/price-sources.front-component';
    window.React = React;
    window.act = act;
    const root = createRoot(document.querySelector('main'));
    window.mount = () => root.render(<PriceSources />);
    window.unmount = () => root.unmount();
  `, loader: 'tsx' },
  external: ['twenty-sdk/define', 'twenty-sdk/front-component', 'src/front-components/app-route', 'src/ids'],
  define: { 'process.env.NODE_ENV': '"development"' },
  alias: { react: './node_modules/react' },
  tsconfigRaw: { compilerOptions: { paths: { 'src/*': ['./src/*'] }, baseUrl: app } }, bundle: true, write: false,
}).outputFiles[0].text;

const card = {
  sources: {
    listing: { name: 'شقة وسط البلد', dealType: 'SALE', status: 'UNCONFIRMED', askingPrice: { amountMicros: 2100000000000, currencyCode: 'EGP' } },
    area: { name: 'وسط البلد' }, home: { id: 'subject', sizeM2: 120 }, deals: [], originals: [], promotions: [], quotes: [],
  },
  comparisons: { records: 9, subject: 0, comparable: 9, groups: [], located: true, valuation: {
    range: { low: 1440000, middle: 1680000, high: 1920000, rates: [12000, 14000, 16000] },
    effective: 9, confidence: 'medium', points: Array(9).fill({ weight: 1 }),
  } },
  reference: { value: 14583, total: 1749960, gap: 20, storedGap: 2.9, queued: false, auditAllowed: true, audit: null },
};

async function render(t, replies) {
  const { window } = new JSDOM('<main></main>', { runScripts: 'outside-only' });
  window.setImmediate = setImmediate;
  const channels = [];
  window.MessageChannel = class extends MessageChannel {
    constructor() { super(); channels.push(this); }
  };
  window.IS_REACT_ACT_ENVIRONMENT = true;
  window.require = () => ({
    defineFrontComponent: ({ component }) => component, uid: () => '', useRecordId: () => 'listing',
    callRoute: async () => {
      const next = replies.shift();
      if (!next) throw new Error('offline');
      return next;
    },
  });
  window.eval(script);
  const { act, document } = window;
  t.after(async () => { await act(window.unmount); window.close(); channels.forEach(({ port1 }) => port1.close()); });
  const find = (id) => document.querySelector('[data-testid="' + id + '"]');
  const click = (element) => act(() => element.click());
  const escape = (element) => act(() => { element.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await act(window.mount);
  return { find, click, escape, document };
}

test('folded answer uses the nearest boundary and both explanations return to their own button', async (t) => {
  const { find, click, escape, document } = await render(t, [card]);
  assert.match(find('owner-answer').textContent, /1,440,000.*1,920,000.*180,000/);
  assert.doesNotMatch(find('owner-answer').textContent, /420,000|2.9/);
  assert.match(find('area-reference').textContent, /20.*إعادة الحساب.*2.9.*مش في/);
  const button = find('price-toggle');
  await click(button);
  assert.match(find('owner-answer').textContent, /14,000 × 120 ≈ 1,680,000/);
  const area = find('area-reference').querySelector('button');
  await click(area);
  assert.match(find('area-audit').textContent, /سجل الحساب ناقص/);
  await escape(find('area-audit'));
  assert.equal(document.activeElement, area);
  await escape(find('price-history'));
  assert.equal(document.activeElement, button);
  assert.equal(find('price-history'), null);
  await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'تحديث'));
  assert.ok(document.querySelector('[role=alert]'));
  assert.equal(find('owner-answer'), null);
});

test('thin evidence and unavailable sources never turn into a seller estimate', async (t) => {
  const { find, click } = await render(t, [{ ...card, comparisons: { ...card.comparisons,
    valuation: { points: [], effective: 0, range: null, confidence: 'insufficient' } }, reference: null }]);
  assert.match(find('owner-answer').textContent, /البيانات مش كفاية/);
  assert.doesNotMatch(find('owner-answer').textContent, /جنيه|٪/);
  assert.equal(find('area-reference'), null);
  for (let i = 0; i < 4; i++) await click(find('price-toggle'));
  assert.equal(find('price-history'), null);
});
