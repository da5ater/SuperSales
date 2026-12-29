import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';

const app = fileURLToPath(new URL('../../../packages/twenty-apps/alameen/', import.meta.url));
const script = buildSync({
  absWorkingDir: app,
  stdin: { resolveDir: app, contents: `
    import React, { act, createElement } from 'react';
    import { createHtmlHostWrapper } from '../../twenty-front-component-renderer/src/host/utils/createHtmlHostWrapper';
    import { handlePriceHistoryKeyDown } from '../../twenty-front/src/modules/page-layout/widgets/front-component/utils/handlePriceHistoryKeyDown';
    import { createRoot } from 'react-dom/client';
    import PriceSources from 'src/front-components/price-sources.front-component';
    window.React = React;
    window.act = act;
    const root = createRoot(document.querySelector('main'));
    const HostDiv = createHtmlHostWrapper('div');
    window.renderElement = (type, props, ...children) => {
      if (!window.remote || typeof type !== 'string') return createElement(type, props, ...children);
      // Worker refs have no DOM focus method, and worker event methods cannot stop host bubbling.
      const { ref, onKeyDown, ...rest } = props ?? {};
      if (!onKeyDown) return createElement(type, rest, ...children);
      return createElement(HostDiv, { ...rest, onKeyDown: detail =>
        onKeyDown({ ...detail, preventDefault() {}, stopPropagation() {} }) }, ...children);
    };
    window.mount = () => root.render(window.remote
      ? createElement('section', { onKeyDown: handlePriceHistoryKeyDown }, <PriceSources />)
      : <PriceSources />);
    window.unmount = () => root.unmount();
  `, loader: 'tsx' },
  external: ['twenty-sdk/define', 'twenty-sdk/front-component', 'src/front-components/app-route', 'src/ids'],
  define: { 'process.env.NODE_ENV': '"development"' },
  alias: { react: './node_modules/react', '@': '../../twenty-front-component-renderer/src' },
  jsxFactory: 'window.renderElement',
  tsconfigRaw: { compilerOptions: { paths: { 'src/*': ['./src/*'] }, baseUrl: app } }, bundle: true, write: false,
}).outputFiles[0].text;

const card = {
  sources: {
    listing: { id: 'listing', name: 'شقة وسط البلد', dealType: 'SALE', status: 'UNCONFIRMED', askingPrice: { amountMicros: 2100000000000, currencyCode: 'EGP' } },
    area: { name: 'وسط البلد' }, home: { id: 'subject', sizeM2: 120 }, deals: [], originals: [], promotions: [], quotes: [],
  },
  comparisons: { records: 9, subject: 0, comparable: 9, groups: [], located: true, valuation: {
    range: { low: 1440000, middle: 1680000, high: 1920000, rates: [12000, 14000, 16000] },
    effective: 9, confidence: 'medium', points: Array(9).fill({ weight: 1 }),
  } },
  reference: { value: 14583, total: 1749960, gap: 20, storedGap: 2.9, queued: false, auditAllowed: true, audit: null },
};

async function render(t, replies, remote = false) {
  const { window } = new JSDOM('<main></main>', { runScripts: 'outside-only' });
  window.remote = remote;
  window.setImmediate = setImmediate;
  const channels = [];
  window.MessageChannel = class extends MessageChannel {
    constructor() { super(); channels.push(this); }
  };
  window.IS_REACT_ACT_ENVIRONMENT = true;
  window.require = () => ({
    useFrontComponentExecutionContext: (select) => select({ locale: 'ar-SA' }),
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
  const click = (element) => act(async () => { element.click(); });
  const escape = (element) => act(() => { element.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await act(async () => window.mount());
  return { find, click, escape, document };
}

test('folded answer uses the nearest boundary and both explanations return to their own button', async (t) => {
  const { find, click, escape, document } = await render(t, [card]);
  assert.match(find('owner-answer').textContent, /1,440,000.*1,920,000.*180,000/);
  assert.doesNotMatch(find('owner-answer').textContent, /420,000|2.9/);
  assert.doesNotMatch(find('area-reference').textContent, /إعادة الحساب/);
  const button = find('price-toggle');
  await click(button);
  assert.match(find('owner-answer').textContent, /14,000 × 120 ≈ 1,680,000/);
  const area = find('area-reference').querySelector('button');
  await click(area);
  assert.match(find('area-audit').textContent, /20.*إعادة الحساب.*2.9.*مش في.*سجل الحساب ناقص/);
  await escape(find('area-audit'));
  assert.equal(document.activeElement, area);
  await escape(find('price-history'));
  assert.equal(document.activeElement, button);
  assert.equal(find('price-history'), null);
  await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'تحديث'));
  assert.ok(document.querySelector('[role=alert]'));
  assert.equal(find('owner-answer'), null);
});

test('a market range stays beside the ask when there is no signed or area amount', async (t) => {
  const { find } = await render(t, [{ ...card, reference: null }]);
  assert.match(find('brief-range').textContent, /1,440,000–1,920,000/);
  assert.match(find('owner-answer').textContent, /2,100,000.*1,920,000.*180,000/);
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

test('serialized Escape closes just the audit and restores the active host button', async (t) => {
  const { find, click, escape, document } = await render(t, [card], true);
  const price = find('price-toggle');
  const area = find('area-toggle');
  for (const withComparison of [true, false]) {
    if (withComparison) await click(price);
    await click(area);
    find('area-audit').focus();
    assert.equal(document.activeElement, find('area-audit'));
    await escape(find('area-audit'));
    assert.equal(find('area-audit'), null);
    assert.equal(document.activeElement, area);
    assert.equal(area.getAttribute('aria-expanded'), 'false');
    assert.equal(price.getAttribute('aria-expanded'), String(withComparison));
    assert.equal(Boolean(find('price-comparisons')), withComparison);
    if (withComparison) {
      find('comparison-list').focus();
      await escape(find('comparison-list'));
      assert.equal(find('price-comparisons'), null);
      assert.equal(document.activeElement, price);
    }
  }
});

test('a grouped manual session identifies the actor without inventing an intermediate correction', async (t) => {
  const edit = { at: '2026-10-12T12:00:00Z', writer: 'مراجع العينة', before: 14583 };
  const { find, click } = await render(t, [{ ...card, reference: { ...card.reference, edit } }], true);
  await click(find('area-toggle'));
  const text = find('area-audit').textContent;
  assert.match(text, /تعديل يدوي باسم مراجع العينة.*وقت بداية السجل المجمّع/);
  assert.match(text, /القيم اللي في النص مش محفوظين.*أول السجل وآخره واحد.*14,583/);
  assert.doesNotMatch(text, /14,800|من 14,583 لـ 14,583/);
});

for (const [ask, signed, words] of [[1900000, '+100,000', 'أعلى'], [1700000, '-100,000', 'أقل'], [1800000, '0', 'مساوي']]) {
  test('the area reference gives a signed EGP amount for ' + ask, async (t) => {
    const { find } = await render(t, [{ ...card, reference: { ...card.reference, total: 1800000, value: 15000 },
      sources: { ...card.sources, listing: { ...card.sources.listing, askingPrice: { amountMicros: ask * 1e6, currencyCode: 'EGP' } } } }]);
    const gap = find('price-difference');
    assert.equal(gap.querySelector('bdi').textContent, signed);
    assert.ok(gap.textContent.includes(words));
    assert.match(gap.textContent, /مش سعر بيع مؤكد/);
  });
}

test('the signed source is the linked contract, even with an identical office quote', async (t) => {
  const amount = { amountMicros: 1750000000000, currencyCode: 'EGP' };
  const sources = {
    ...card.sources,
    listing: { ...card.sources.listing, id: 'listing', propertyId: 'subject', status: 'AVAILABLE',
      lastConfirmedAt: new Date().toISOString(), askingPrice: { ...amount, amountMicros: 1800000000000 } },
    home: { ...card.sources.home, propertyType: 'APARTMENT' },
    quotes: [{ price: amount, source: 'OTHER_OFFICE' }],
    deals: [{ id: 'signed', listingId: 'listing', propertyId: 'subject', stage: 'CONTRACT_SIGNED', soldPrice: amount }],
  };
  const { find, click, document } = await render(t, [{ ...card, sources }]);
  assert.doesNotMatch(find('brief-say').textContent, /1,750|1,800/);
  assert.equal(find('signed-evidence').getAttribute('href'), '/object/deal/signed');
  assert.match(find('price-difference').textContent, /\+50,000/);
  await click(find('brief-area'));
  assert.equal(find('signed-evidence'), null);
  assert.match(find('area-reference').textContent, /14,583 جنيه للمتر × 120 م² = 1,749,960/);
  assert.match(find('price-difference').textContent, /\+50,040/);
  await click(find('brief-signed'));
  assert.equal(find('area-reference').closest('[hidden]').style.display, 'none');
  await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'تحديث'));
  assert.ok(document.querySelector('[role=alert]'));
  assert.doesNotMatch(document.body.textContent, /1,800,000|1,750,000|50,000/);
});
