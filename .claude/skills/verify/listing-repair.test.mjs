// Run with node --test after installing the repository and alameen dependencies.
// Exercise the actual Today component with controlled, out-of-order route replies.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';

const app = fileURLToPath(new URL('../../../packages/twenty-apps/alameen/', import.meta.url));
const script = buildSync({
  absWorkingDir: app,
  stdin: {
    resolveDir: app,
    contents: `
      import { createElement, act } from 'react';
      import { createRoot } from 'react-dom/client';
      import Decisions from 'src/front-components/decisions.front-component';
      const root = createRoot(document.querySelector('main'));
      window.act = act;
      window.mount = () => root.render(createElement(Decisions));
      window.unmount = () => root.unmount();
    `,
  },
  external: ['twenty-sdk/define', 'twenty-sdk/front-component', 'src/front-components/app-route', 'src/ids'],
  define: { 'process.env.NODE_ENV': '"development"' },
  jsx: 'automatic', bundle: true, write: false,
}).outputFiles[0].text;

const queue = (detail) => ({
  items: [{ key: 'listing', module: 'vivia', type: 'listing.notReady', recordId: 'one',
    line: 'شقة', detail, money: { amount: null }, dueAt: null }],
  total: 1,
});
const checked = (floor = null, rooms = null) => ({
  ok: true, saved: floor !== null, checked: true,
  checklist: { property: { id: 'flat', floor, rooms }, editable: ['floor', 'rooms'] },
});

async function openReview(t, replies) {
  const { window } = new JSDOM('<main></main>', { runScripts: 'outside-only' });
  window.setImmediate = setImmediate;
  const channels = [];
  window.MessageChannel = class extends MessageChannel {
    constructor() { super(); channels.push(this); }
  };
  window.IS_REACT_ACT_ENVIRONMENT = true;
  window.require = () => ({
    defineFrontComponent: ({ component }) => component, uid: () => '',
    callRoute: async () => replies.shift(),
  });
  window.eval(script);
  const { act, document } = window;
  t.after(async () => { await act(window.unmount); window.close(); channels.forEach(({ port1 }) => port1.close()); });
  const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(text));
  const click = async (label) => act(() => button(label).click());
  const save = async (field, value) => {
    const input = document.querySelector(`[data-testid="repair-${field}"]`);
    await act(() => {
      input.value = value;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await click('حفظ');
  };
  await act(window.mount);
  await click('راجع الناقص');
  return { act, button, click, save, document };
}

test('a pending repair blocks competing actions and a relink warning survives closing', async (t) => {
  const saveReply = Promise.withResolvers();
  const { act, button, click, save, document } = await openReview(t, [queue('13/16'), checked(), saveReply.promise]);
  await save('floor', '٠');
  for (const label of ['اقفل المراجعة', 'تعديل', 'تخطي', 'أجّل']) assert.equal(button(label).disabled, true, label);
  await click('اقفل المراجعة');
  await act(async () => saveReply.resolve({ ok: false, reason: 'savedRelinked' }));
  await click('اقفل المراجعة');
  assert.match(document.body.textContent, /اتحفظ على العقار السابق/);
});

test('slow floor refresh cannot replace the more recent room count', async (t) => {
  const floor = Promise.withResolvers(), rooms = Promise.withResolvers();
  const { act, button, click, save } = await openReview(t, [
    queue('13/16'), checked(), checked(0), floor.promise, checked(0, 3), rooms.promise,
  ]);
  await save('floor', '٠');
  await save('rooms', '٣');
  await act(async () => rooms.resolve(queue('15/16')));
  await act(async () => floor.resolve(queue('14/16')));
  await click('اقفل المراجعة');
  assert.match(button('راجع الناقص').textContent, /15\/16/);
});
