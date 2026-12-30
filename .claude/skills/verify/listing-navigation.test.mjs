import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';

const app = fileURLToPath(new URL('../../../packages/twenty-apps/alameen/', import.meta.url));
const script = buildSync({
  absWorkingDir: app,
  stdin: { resolveDir: app, loader: 'tsx', contents: `
    import React, { act, useRef } from 'react';
    import { createRoot } from 'react-dom/client';
    import { createBrowserRouter, Link, RouterProvider, useLocation } from 'react-router-dom';
    import { ListingNavigation } from '../../twenty-front/src/modules/page-layout/widgets/front-component/components/ListingNavigation';
    import { handlePriceHistoryKeyDown } from '../../twenty-front/src/modules/page-layout/widgets/front-component/utils/handlePriceHistoryKeyDown';
    import { createHtmlHostWrapper } from '../../twenty-front-component-renderer/src/host/utils/createHtmlHostWrapper';
    import { Summary } from 'src/front-components/price-sources.front-component';
    import { ListingRepair } from 'src/front-components/listing-repair';
    import Decisions from 'src/front-components/decisions.front-component';
    window.React = React;
    const Input = createHtmlHostWrapper('input');
    window.renderElement = (type, props, ...children) => React.createElement(type === 'input' ? Input : type, props, ...children);
    const DeferredSummary = () => {
      const [ready, setReady] = React.useState(!window.deferSummary);
      window.showSummary = () => setReady(true);
      return ready ? <Summary {...window.card} /> : null;
    };
    const Preview = ({ id }) => {
      const [expanded, setExpanded] = React.useState(false);
      return <div data-testid={'listing-repair-' + id}>
        {['floor', 'rooms'].map(field => <label key={field}>
          <button data-testid={'repair-jump-' + field}>{field}</button>
          <input data-testid={'repair-' + field} />
        </label>)}
        <div data-testid={expanded ? 'repair-preview' : undefined}>
          <button data-testid={expanded ? 'repair-preview-close' : 'repair-preview-open'}
            onClick={() => setExpanded(!expanded)}>video</button>
          {expanded && <button data-testid="repair-review-clip" onKeyDown={event => {
            if (event.key === 'Escape') setExpanded(false);
          }}>Review Garden 13</button>}
          {expanded && window.clip && <video tabIndex={0} controls data-testid="repair-preview-player" />}
          {expanded && <button disabled={window.lockUpload} data-testid="repair-preview-upload">Upload edited video</button>}
        </div>
      </div>;
    };
    const Call = () => {
      const [request, setRequest] = React.useState('downtown');
      const [member, setMember] = React.useState(1);
      const [brief, setBrief] = React.useState(true);
      const ref = useRef(null);
      return <section ref={ref} onKeyDown={handlePriceHistoryKeyDown}>
        <ListingNavigation key={member} container={ref} widgetId="widget" />
        <div data-testid="call-panel">
          <button data-testid="call-request-downtown" aria-pressed={request === 'downtown'} onClick={() => setRequest('downtown')} />
          <button data-testid="call-request-other" aria-pressed={request === 'other'} onClick={() => setRequest('other')} />
          <button data-testid="change-member" onClick={() => setMember(member + 1)} />
          <button data-testid="call-price" onClick={() => setBrief(!brief)} />
          <textarea data-testid="call-note" />
          {brief && <DeferredSummary />}
        </div>
      </section>;
    };
    const Widget = () => {
      const ref = useRef(null);
      const { pathname, hash } = useLocation();
      if (hash === '#call') return <Call />;
      if (hash === '#preview') return <section ref={ref}>
        <ListingNavigation container={ref} widgetId="gallery" />
        <Preview id="first" /><Preview id="second" />
      </section>;
      if (pathname === '/object/listing/tabs') return <>
        <Link to="#post" data-testid="post-tab">البوست</Link>
        <Link to="#vivia" data-testid="vivia-tab">فيفيا</Link>
        {hash === '#vivia' && <section ref={ref}>
          <ListingNavigation container={ref} widgetId="gallery" />
          <ListingRepair listingId="tabs" />
        </section>}
      </>;
      return <section ref={ref} onKeyDown={handlePriceHistoryKeyDown}>
        <ListingNavigation container={ref} widgetId="widget" />
        {pathname === '/page/today' ? <Decisions /> : <DeferredSummary />}
      </section>;
    };
    const router = createBrowserRouter([
      { path: '/prior', element: <div>prior</div> },
      { path: '*', loader: async () => null, element: <Widget /> },
    ]);
    const root = createRoot(document.querySelector('main'));
    window.act = act;
    window.router = router;
    window.mount = () => root.render(<RouterProvider router={router} future={{ v7_startTransition: true }} />);
    window.dispose = () => { root.unmount(); router.dispose(); };
  ` },
  external: ['src/pulse/live', 'twenty-sdk/define', 'twenty-sdk/front-component', 'src/front-components/app-route', 'src/ids'],
  define: { 'process.env.NODE_ENV': '"development"' },
  alias: { 'react-dom': './node_modules/react-dom', react: './node_modules/react', '@': '../../twenty-front-component-renderer/src' },
  jsxFactory: 'window.renderElement',
  tsconfigRaw: { compilerOptions: { paths: { 'src/*': ['./src/*'] }, baseUrl: app } }, bundle: true, write: false,
}).outputFiles[0].text;

const listing = '/object/listing/one?tab=summary#detail';
const today = '/page/today';
async function setup(t, path) {
  const { window } = new JSDOM('<main></main>', { url: 'https://app.test/prior', runScripts: 'outside-only' });
  const { document, history } = window;
  const requests = [];
  Object.assign(window, { Request, Response, Headers, AbortController, AbortSignal, TextEncoder, TextDecoder, setImmediate });
  window.HTMLElement.prototype.scrollIntoView = function (options) { this.scrolled = options; };
  const channels = [];
  window.MessageChannel = class extends MessageChannel {
    constructor() { super(); channels.push(this); }
  };
  window.IS_REACT_ACT_ENVIRONMENT = true;
  window.card = {
    data: { listing: { name: 'flat', dealType: 'SALE' }, quotes: [], originals: [], deals: [], promotions: [] },
    reference: { value: 14000, audit: null, total: null, gap: null },
    comparisons: { groups: [], records: 0, distinct: 0, subject: 0, comparable: 0 },
  };
  let floor = null;
  window.require = () => ({
    useFrontComponentExecutionContext: (select) => select({ locale: 'ar-SA' }),
    listenToObject: () => () => {}, apiUrl: () => '',
    defineFrontComponent: ({ component }) => component, uid: () => '',
    callRoute: async (route, body) => {
      if (route === '/family-intake') return { ok: true, items: [] };
      if (route === '/type-questions') return { propertyId: 'flat', questions: [] };
      if (route === '/health') return { modules: [] };
      requests.push([route, body.action]);
      if (route === '/decisions') return { total: 1, items: [{ key: 'one', recordId: 'one', module: 'vivia',
        type: 'listing.notReady', line: 'flat', money: {}, open: { subject: 'listing', id: 'one' } }] };
      if (body.action === 'options') return window.videoOptions;
      if (body.action === 'save') floor = body.value;
      return { ok: true, saved: body.action === 'save', checklist: { property: { id: 'flat', propertyType: 'APARTMENT', floor, rooms: null }, editable: ['floor', 'rooms'],
        viviaMissing: window.videoOptions ? ['EDITED_VIDEO'] : [] } };
    },
  });
  window.eval(script);
  const { act, router } = window;
  t.after(async () => { await act(window.dispose); window.close(); channels.forEach(({ port1 }) => port1.close()); });
  await act(window.mount);
  const go = (to) => act(async () => { await router.navigate(to, { state: { retained: 'yes' } }); });
  await go(path);
  const find = id => document.querySelector('[data-testid="' + id + '"]');
  const click = id => act(async () => find(id).click());
  const press = (node, key) => act(async () => node.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })));
  const wait = async (condition) => {
    for (let i = 0; i < 50 && !condition(); ++i) await act(async () => new Promise(resolve => setTimeout(resolve, 5)));
    assert.ok(condition(), document.body.textContent.slice(0, 200));
  };
  const traverse = async direction => {
    const changed = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }));
    await act(async () => { history[direction](); await changed; });
  };
  return { window, act, document, find, click, press, wait, go, traverse, requests, router, history };
}

test('a listing keeps identical names linked to the right roles and never guesses an original author', async t => {
  const { window, go, find, click } = await setup(t, '/prior');
  const data = window.card.data;
  const contact = id => ({ id, name: { firstName: 'سعيد', lastName: 'علي' } });
  Object.assign(data.listing, { sourcedBy: contact('introducer'), owner: contact('owner'), createdBy: { name: 'سعيد علي' } });
  data.home = { id: 'flat', name: 'شقة' };
  data.quotes = [{ id: 'seen', source: 'FACEBOOK_GROUP', poster: contact('poster'), createdBy: { name: 'محرر' },
    seenAt: '2026-10-10', recordedAt: '2026-10-11', price: null, priceUnit: 'TOTAL' }];
  data.originals = [{ id: 'post', sightingId: 'seen', postedAt: '2026-10-09', authorLink: null }];
  await go(listing);
  const roles = find('listing-attribution');
  assert.match(roles.textContent, /مين جاب العرض للمكتب؟ سعيد علي.*مالك العقار · سعيد علي.*سجّل العرض · سعيد علي/);
  assert.deepEqual([...roles.querySelectorAll('a')].map(link => link.pathname), ['/object/person/introducer', '/object/person/owner']);
  await click('price-toggle');
  const seen = find('sighting-attribution-seen');
  assert.equal(seen.querySelector('a').pathname, '/object/person/poster');
  assert.match(seen.textContent, /صاحب المنشور حسب الرصد · سعيد علي.*سجّل الرصد · محرر/);
  assert.match(find('price-history').textContent, /ناشر البوست الأصلي · مش معروف/);
});

test('an integration name is not a human recorder', async t => {
  const { window, go, find } = await setup(t, '/prior');
  window.card.data.listing.createdBy = { name: 'Integration key', source: 'API' };
  await go(listing);
  const text = find('listing-attribution').textContent;
  assert.doesNotMatch(text, /Integration key/);
  assert.match(text, /تسجيل آلي/);
});

test('browser Back and Forward follow the rendered price layers on the same URL', { timeout: 5000 }, async t => {
  const { document, find, click, traverse, history, window, router } = await setup(t, listing);
  const url = window.location.href;
  const start = history.length;
  await click('price-toggle');
  await click('area-toggle');
  assert.equal(history.length, start + 2);
  await traverse('back');
  assert.equal(window.location.href, url);
  assert.ok(find('price-history'));
  assert.equal(find('area-audit'), null);
  assert.equal(document.activeElement, find('area-toggle'));
  assert.equal(find('area-toggle').scrolled.block, 'nearest');
  await traverse('forward');
  assert.ok(find('area-audit'));
  assert.ok(find('price-history'));
  await traverse('back');
  await traverse('back');
  assert.equal(find('price-history'), null);
  assert.equal(document.activeElement, find('price-toggle'));
  assert.equal(router.state.location.state.retained, 'yes');
  await traverse('back');
  assert.equal(window.location.pathname, '/prior');
  await traverse('forward');
  assert.equal(window.location.href, url);
  assert.equal(find('price-history'), null);
});

test('Escape and click close consume their own entries, including an audit opened alone', { timeout: 5000 }, async t => {
  const { find, click, press, wait, history, traverse, window } = await setup(t, listing);
  const start = history.state.idx;
  await click('area-toggle');
  await press(find('area-audit'), 'Escape');
  await wait(() => history.state.idx === start);
  assert.equal(find('area-audit'), null);
  await click('price-toggle');
  await click('area-toggle');
  await click('area-toggle');
  await wait(() => history.state.idx === start + 1);
  assert.ok(find('price-history'));
  await click('price-toggle');
  await wait(() => history.state.idx === start);
  await traverse('back');
  assert.equal(window.location.pathname, '/prior');
});

for (const [field, text] of [['floor', '٠'], ['rooms', '٣']]) {
  test('dirty ' + field + ' stays in place until explicit cancellation', { timeout: 5000 }, async t => {
    const { act, window, document, go, click, find, wait, traverse, press, requests, history } = await setup(t, today);
    await click('decision-repair-one');
    const input = find('repair-' + field);
    await act(async () => {
      input.value = text;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await traverse('back');
    await wait(() => window.location.pathname === today && history.state.idx === 1);
    assert.equal(document.activeElement, input);
    assert.equal(input.value, text);
    assert.equal(window.dispatchEvent(new window.Event('beforeunload', { cancelable: true })), false);
    await go('/prior');
    assert.equal(window.location.pathname, today);
    assert.equal(input.value, text);
    await press(input, 'Escape');
    assert.equal(input.value, '');
    assert.equal(window.dispatchEvent(new window.Event('beforeunload', { cancelable: true })), true);
    await traverse('back');
    assert.equal(window.location.pathname, '/prior');
    assert.deepEqual(requests, [['/decisions', undefined], ['/listing-repair', 'read']]);
  });
}

test('closing both layers returns to the original entry, then Forward reopens the chosen filter', { timeout: 5000 }, async t => {
  const { act, document, find, click, wait, history, traverse } = await setup(t, listing);
  const start = history.state.idx;
  await click('price-toggle');
  const excluded = () => [...document.querySelectorAll('button')].find(b => b.textContent === 'سجلات مستبعدة');
  await act(async () => excluded().click());
  await click('area-toggle');
  await click('price-toggle');
  await wait(() => history.state.idx === start);
  assert.equal(find('price-history'), null);
  assert.equal(find('area-audit'), null);
  await traverse('forward');
  assert.ok(find('price-history'));
  assert.equal(excluded().getAttribute('aria-pressed'), 'true');
  await traverse('forward');
  assert.ok(find('area-audit'));
});

test('a fresh listing link adds no entry and an untouched input does not block departure', { timeout: 5000 }, async t => {
  const { window, click, go, traverse, history } = await setup(t, listing);
  assert.equal(history.length, 2);
  await traverse('back');
  assert.equal(window.location.pathname, '/prior');
  await go(today);
  await click('decision-repair-one');
  await click('repair-floor');
  await traverse('back');
  assert.equal(window.location.pathname, '/prior');
});

test('a late widget restores both layers once after returning from another page', { timeout: 5000 }, async t => {
  const { act, find, click, history, window, go, traverse } = await setup(t, listing);
  await click('price-toggle');
  await click('area-toggle');
  await go('/prior');
  window.deferSummary = true;
  const length = history.length;
  await traverse('back');
  assert.equal(find('price-toggle'), null);
  await act(async () => window.showSummary());
  assert.ok(find('price-history'));
  assert.ok(find('area-audit'));
  assert.equal(history.length, length);
  await traverse('forward');
  assert.equal(window.location.pathname, '/prior');
});

for (const [method, finish] of [['back', 'save'], ['back', 'cancel'], ['link', 'save'], ['link', 'cancel']]) {
  test('gallery tab ' + method + ' protects the draft until ' + finish, { timeout: 5000 }, async t => {
    const { act, window, document, click, find, traverse, wait, press, requests } = await setup(t, '/object/listing/tabs#post');
    await click('vivia-tab');
    const input = find('repair-floor');
    await act(async () => {
      input.value = '٠';
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    if (method === 'back') await traverse('back');
    else await click('post-tab');
    await wait(() => window.location.hash === '#vivia');
    assert.equal(document.activeElement, input);
    assert.equal(find('repair-floor').value, '٠');
    await press(input, finish === 'save' ? 'Enter' : 'Escape');
    assert.equal(input.value, finish === 'save' ? '0' : '');
    assert.equal(find('repair-draft'), null);
    if (method === 'back') await traverse('back');
    else await click('post-tab');
    assert.equal(window.location.hash, '#post');
    assert.equal(find('repair-floor'), null);
    assert.deepEqual(requests.map(([, action]) => action), finish === 'save' ? ['read', 'save'] : ['read']);
    await click('vivia-tab');
    assert.equal(find('repair-floor').value, finish === 'save' ? '0' : '');
  });
}

for (const method of ['Escape', 'click']) {
  test(method + ' closing a nested audit preserves focus after the router settles', { timeout: 5000 }, async t => {
    const { document, find, click, press, wait, history, router } = await setup(t, listing);
    const start = history.state.idx;
    await click('price-toggle');
    await click('area-toggle');
    find('area-toggle').focus();
    if (method === 'click') await click('area-toggle');
    else await press(find('area-audit'), 'Escape');
    await wait(() => history.state.idx === start + 1 && router.state.location.state.listingExplanation.layer === 'price');
    assert.equal(find('area-audit'), null);
    assert.ok(find('price-history'));
    assert.equal(document.activeElement?.dataset.testid, 'area-toggle');
  });
}

for (const path of ['/object/listing/one#preview', '/page/today#preview']) {
  test('repair jumps and returns on ' + path, { timeout: 5000 }, async t => {
    const { document, find, click, press, wait, traverse, history, window } = await setup(t, path);
    const start = history.state.idx;
    for (const field of ['floor', 'rooms']) {
      await click('repair-jump-' + field);
      assert.equal(document.activeElement, find('repair-' + field));
    }
    find('repair-rooms').value = '٣';
    for (const method of ['back', 'Escape']) {
      window.clip = method === 'Escape';
      await click('repair-preview-open');
      await wait(() => history.state.idx === start + 1);
      assert.equal(document.activeElement, find(window.clip ? 'repair-preview-player' : 'repair-preview-upload'));
      if (method === 'back') await traverse('back');
      else await press(document.activeElement, 'Escape');
      await wait(() => history.state.idx === start && find('repair-preview-open'));
      assert.equal(document.activeElement, find('repair-preview-open'));
      assert.equal(find('repair-rooms').value, '٣');
      assert.equal(window.location.pathname + window.location.hash, path);
    }
  });
}

for (const method of ['back', 'Escape']) {
  test(method + ' targets the second Today offer with one or both previews open', { timeout: 5000 }, async t => {
    const { act, document, find, press, wait, traverse, history, window } = await setup(t, today + '#preview');
    window.clip = true;
    const control = (offer, action) => find('listing-repair-' + offer).querySelector('[data-testid="repair-preview-' + action + '"]');
    for (const both of [false, true]) {
      if (both) await act(async () => control('first', 'open').click());
      const start = history.state.idx;
      await act(async () => control('second', 'open').click());
      assert.ok(document.activeElement === control('second', 'player'));
      if (method === 'back') await traverse('back');
      else await press(document.activeElement, 'Escape');
      await wait(() => history.state.idx === start && control('second', 'open'));
      assert.ok(document.activeElement === control('second', 'open'));
      assert.ok(control('first', both ? 'close' : 'open'));
    }
  });
}

for (const method of ['back', 'Escape']) {
  test(method + ' restores both Today scroll positions unless the operator moved', { timeout: 5000 }, async t => {
    const { act, document, find, history, press, traverse, wait, window } = await setup(t, today + '#preview');
    window.clip = true;
    const row = find('listing-repair-second');
    const list = row.parentElement;
    const page = list.parentElement;
    list.style.overflowY = page.style.overflowY = 'auto';
    const offsets = () => [list.scrollTop, page.scrollTop];

    // JSDOM has no layout. Model the player's nearest scroll, then the inner
    // clamp and outer scroll anchoring observed when the preview collapses.
    window.HTMLElement.prototype.scrollIntoView = function () {
      if (this.dataset.testid === 'repair-preview-player') list.scrollTop += 124;
    };
    row.addEventListener('click', event => {
      if (event.target.dataset.testid === 'repair-preview-close') {
        list.scrollTop = Math.min(list.scrollTop, 4427);
        page.scrollTop = 1216;
      }
    });

    const opener = () => row.querySelector('[data-testid="repair-preview-open"]');
    const start = history.state.idx;
    for (const moved of [false, true]) {
      list.scrollTop = 4421;
      page.scrollTop = 1125;
      await act(async () => opener().click());
      await wait(() => history.state.idx === start + 1);
      assert.deepEqual(offsets(), [4545, 1125]);
      if (moved) list.scrollTop -= 195;
      if (method === 'back') await traverse('back');
      else await press(document.activeElement, 'Escape');
      await wait(() => history.state.idx === start && opener());
      assert.equal(document.activeElement, opener());
      assert.deepEqual(offsets(), [moved ? 4350 : 4421, 1125]);
    }
  });
}

for (const moved of [false, true]) {
  test('pending video options ' + (moved ? 'keep a deliberate scroll' : 'ignore layout drift'), async t => {
    const { act, click, document, find, traverse, window } = await setup(t, today);
    const options = Promise.withResolvers();
    window.videoOptions = options.promise;
    await click('decision-repair-one');
    const input = find('repair-floor');
    await act(async () => {
      input.value = '٧';
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const list = document.querySelector('section');
    list.style.overflowY = 'auto';
    list.scrollTop = 1170;
    await click('repair-preview-open');
    assert.ok(find('repair-preview-open').disabled);
    if (moved) list.dispatchEvent(new window.WheelEvent('wheel', { deltaY: -95, bubbles: true }));
    list.scrollTop = 1075;
    await act(async () => options.resolve({ ok: true, options: {
      items: [{ id: 'clip', name: 'Garden 13', previewUrl: '/garden.mp4' }],
    } }));
    assert.ok(find('repair-preview-player'));
    await traverse('back');
    assert.equal(document.activeElement.dataset.testid, 'repair-preview-open');
    assert.equal(find('repair-floor').value, '٧');
    assert.equal(list.scrollTop, moved ? 1075 : 1170);
  });
}

test('an absent video with a draft focuses Close when Upload is disabled', async t => {
  const { document, find, click, window } = await setup(t, today + '#preview');
  window.lockUpload = true;
  await click('repair-preview-open');
  assert.ok(find('repair-preview-upload').disabled);
  assert.ok(document.activeElement === find('repair-preview-close'));
});

test('Escape on the focused Review button dismisses only the native media panel', { timeout: 5000 }, async t => {
  const { act, click, document, find, history, press, router, wait, window } = await setup(t, today + '#preview');
  await click('repair-preview-open');
  const start = history.state.idx;
  const review = find('repair-review-clip');
  review.focus();
  const layer = { objectNameSingular: 'media', opener: { repair: { button: review.dataset.testid, listing: 'listing-repair-first' } } };
  await act(async () => router.navigate(today + '#preview', {
    state: { ...router.state.location.state, recordPanels: { layers: [layer] } },
  }));
  let globalEscapes = 0;
  document.addEventListener('keydown', () => { globalEscapes++; });
  await press(review, 'Escape');
  assert.equal(globalEscapes, 0);
  await wait(() => history.state.idx === start);
  assert.ok(review.isConnected && document.activeElement === review);
  await act(async () => review.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: 'Escape', bubbles: true, repeat: true,
  })));
  assert.ok(find('repair-preview-close'));
});

test('Back restores the area calculation even when the offer opens on a signed contract', async t => {
  const { window, go, click, find, traverse } = await setup(t, '/prior');
  const money = { amountMicros: 1800000000000, currencyCode: 'EGP' };
  const { data, reference } = window.card;
  Object.assign(data.listing, { id: 'offer', propertyId: 'flat', askingPrice: money });
  data.home = { id: 'flat', sizeM2: 120, propertyType: 'APARTMENT' };
  data.deals = [{ id: 'contract', stage: 'CONTRACT_SIGNED', soldPrice: money, listingId: 'offer', propertyId: 'flat' }];
  reference.total = 1680000;
  await go(listing);
  await click('brief-area');
  await click('area-toggle');
  await go('/prior');
  await traverse('back');
  assert.ok(find('area-audit'));
  assert.equal(find('brief-area').getAttribute('aria-pressed'), 'true');
  assert.equal(find('area-audit').closest('[hidden]'), null);
});

for (const path of [today, '/object/person/hala']) {
  test(path + ' keeps the mounted call draft through price Back, Forward and Escape', { timeout: 5000 }, async t => {
    const { document, find, click, press, wait, traverse, history, window } = await setup(t, path + '?view=buyer#call');
    const url = window.location.href;
    const start = history.state.idx;
    const draft = 'Downtown • راجع العقد';
    find('call-note').value = draft;
    await click('price-toggle');
    await click('area-toggle');
    assert.equal(history.state.idx, start + 2);
    assert.ok(!JSON.stringify(history.state).includes(draft));
    await traverse('back');
    assert.ok(find('price-history'));
    assert.equal(find('area-audit'), null);
    assert.equal(document.activeElement, find('area-toggle'));
    await traverse('back');
    assert.equal(find('price-history'), null);
    assert.equal(document.activeElement, find('price-toggle'));
    assert.equal(window.location.href, url);
    await traverse('forward');
    await traverse('forward');
    assert.ok(find('area-audit'));
    await press(find('area-audit'), 'Escape');
    await wait(() => history.state.idx === start + 1);
    await click('price-toggle');
    await wait(() => history.state.idx === start);
    assert.equal(find('call-note').value, draft);
    await traverse('back');
    assert.equal(window.location.pathname, '/prior');
    await traverse('forward');
    assert.equal(find('call-note').value, '');
    await traverse('forward');
    assert.equal(find('price-history'), null);
  });
}

for (const change of ['call-price', 'call-request-other', 'change-member']) {
  test('Forward ignores stale price layers after ' + change, { timeout: 5000 }, async t => {
    const { find, click, traverse, history } = await setup(t, today + '#call');
    const start = history.state.idx;
    await click('price-toggle');
    assert.equal(history.state.idx, start + 1);
    await traverse('back');
    await click(change);
    if (change === 'call-price') await click(change);
    await traverse('forward');
    assert.equal(find('price-history'), null);
    await click('area-toggle');
    assert.equal(history.state.idx, start + 2);
    await traverse('back');
    assert.equal(find('area-audit'), null);
    assert.equal(find('price-history'), null);
  });
}

test('switching requests with the same offer cannot inherit its nested disclosure', async t => {
  const { click, find, history, traverse } = await setup(t, today + '#call');
  await click('price-toggle');
  await click('area-toggle');
  const length = history.length;
  await click('call-request-other');
  assert.equal(find('area-audit'), null);
  assert.equal(find('price-history'), null);
  assert.equal(history.length, length);
  await traverse('back');
  assert.equal(find('price-history'), null);
});
