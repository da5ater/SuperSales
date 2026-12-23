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
      import React, { createElement, act } from 'react';
      import { createRoot } from 'react-dom/client';
      import { createHtmlHostWrapper } from '../../twenty-front-component-renderer/src/host/utils/createHtmlHostWrapper';
      import Decisions from 'src/front-components/decisions.front-component';
      // Use Twenty's value synchronization and serialized input events.
      window.React = React;
      const Input = createHtmlHostWrapper('input');
      window.renderElement = (type, ...args) => createElement(type === 'input' ? Input : type, ...args);
      const root = createRoot(document.querySelector('main'));
      window.act = act;
      window.mountInput = (props) => root.render(createElement(Input, props));
      window.mount = () => root.render(createElement(Decisions));
      window.unmount = () => root.unmount();
    `,
  },
  external: ['twenty-sdk/define', 'twenty-sdk/front-component', 'src/front-components/app-route', 'src/ids'],
  define: { 'process.env.NODE_ENV': '"development"' },
  alias: { react: './node_modules/react', '@': '../../twenty-front-component-renderer/src' },
  tsconfigRaw: { compilerOptions: { paths: { 'src/*': ['./src/*'] }, baseUrl: app } }, jsxFactory: 'window.renderElement', bundle: true, write: false,
}).outputFiles[0].text;

const queue = (detail) => ({
  items: [{ key: 'listing', module: 'vivia', type: 'listing.notReady', recordId: 'one',
    open: { subject: 'listing', id: 'one' }, line: 'شقة', detail, money: { amount: null }, dueAt: null }],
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
  const edit = async (field, value) => {
    const input = document.querySelector(`[data-testid="repair-${field}"]`);
    await act(() => {
      input.value = value;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    return input;
  };
  const save = async (field, value) => {
    await edit(field, value);
    await click('حفظ');
  };
  await act(window.mount);
  await click('راجع الناقص');
  return { act, button, click, edit, save, document, window };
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

test('cancel restores the persisted value in the host and Escape keeps focus', async (t) => {
  const { act, click, edit, save, document, window } = await openReview(t, [
    queue('13/16'), checked(), checked(0), queue('14/16'),
  ]);
  const floor = await edit('floor', '٨');
  floor.focus();
  await act(() => floor.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert.equal(floor.value, '');
  assert.equal(document.activeElement, floor);
  await edit('floor', '٥');
  await click('إلغاء');
  assert.equal(floor.value, '');
  await save('floor', '٠');
  assert.equal(floor.value, '0');
  await edit('floor', '٩');
  await click('إلغاء');
  assert.equal(floor.value, '0');
});

test('a host input without a controlled value preserves edits on rerender', async (t) => {
  const { act, document, window } = await openReview(t, [queue('13/16'), checked()]);
  await act(() => window.mountInput({ defaultValue: '4' }));
  const input = document.querySelector('input');
  assert.equal(input.value, '4');
  input.value = '5';
  await act(() => window.mountInput({ defaultValue: '4', title: 'updated' }));
  assert.equal(input.value, '5');
});

test('the video action offers only reviewed attachments and refreshes Today after saving', async (t) => {
  const sample = checked(0, 3);
  Object.assign(sample.checklist, { viviaProgress: 15 / 16, viviaReady: false, viviaMissing: ['EDITED_VIDEO'] });
  const options = { canUpload: true, items: [{ id: 'pending', name: 'ناقص' }, { id: 'video', name: 'جولة', usable: true }], version: 'one' };
  const ready = { ...sample, checklist: { ...sample.checklist, viviaProgress: 1, viviaReady: true, viviaMissing: [] } };
  const { click, document, button } = await openReview(t, [queue('15/16'), sample, { ...sample, options }, ready, queue('16/16')]);
  await click('ناقص فيديو متعدل');
  assert.match(document.body.textContent, /محتاج ملف وبصمة/);
  assert.ok(button('راجع جولة'));
  assert.equal([...document.querySelectorAll('button')].filter((b) => b.textContent.includes('خلي الملف عام')).length, 1);
  await click('خلي الملف عام');
  assert.match(document.body.textContent, /16\/16/);
  assert.equal(button('ناقص فيديو متعدل'), undefined);
});

test('an operator asks and accepts twice from Today without losing the question source', async (t) => {
  const sample = checked();
  Object.assign(sample.checklist, { canManageReplies: true, limitedReplies: 'on:one', repliesEnabled: true });
  const item = { id: 'q', version: '1', question: 'الدور كام؟', origin: 'محادثة تجريبية', waiters: [] };
  const pending = { rows: [item], pendingId: 'q', reply: 'الدور لسه مش متأكد عندي.' };
  const accepted = { rows: [{ ...item, waiters: [{ conversation: 'one', words: [item.question], owner: 'محمود' }] }] };
  const { click, button, document } = await openReview(t, [queue('13/16'), sample, { rows: [] }, pending, accepted, pending, accepted]);
  await click('راجع الأسئلة');
  for (let i = 0; i < 2; i++) {
    await click('اسأل فيفيا');
    assert.match(document.body.textContent, /الدور لسه مش متأكد/);
    await click('آه، اتأكد لي');
    assert.ok(button('افتح مصدر السؤال'));
    assert.equal(document.body.textContent.match(/متابعة مفتوحة/g)?.length, 1);
    assert.match(document.body.textContent, /المسؤول محمود/);
  }
});

test('Escape returns from an upload action to its original gap', async (t) => {
  const sample = checked(0, 3);
  Object.assign(sample.checklist, { viviaProgress: 15 / 16, viviaReady: false, viviaMissing: ['EDITED_VIDEO'] });
  const empty = { ...sample, options: { version: '', items: [], canUpload: true } };
  const { act, window, document, button, click } = await openReview(t, [queue('15/16'), sample, empty, empty]);
  assert.equal(button('راجع الناقص'), undefined);
  await click('ناقص فيديو متعدل');
  const upload = button('ارفع فيديو متعدل');
  upload.focus();
  await act(() => upload.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert.equal(button('ناقص فيديو متعدل'), upload, 'the remote host must retain the actual focused node');
  assert.equal(document.activeElement, button('ناقص فيديو متعدل'));
  assert.equal(button('ارفع فيديو متعدل'), undefined);
  await click('ناقص فيديو متعدل');
  assert.equal(button('ارفع فيديو متعدل'), upload);
  assert.equal(button('ناقص فيديو متعدل').getAttribute('aria-expanded'), 'true');
});

for (const [field, label] of [['PRICE', 'ناقص السعر'], ['SIZE', 'ناقص المساحة']]) {
  test(`Escape clears ${field} and preserves the inline keyboard control`, async (t) => {
    const sample = checked(0, 3);
    Object.assign(sample.checklist, { viviaProgress: 15 / 16, viviaReady: false, viviaMissing: [field] });
    const open = { ...sample, options: { version: 'one', items: [] } };
    const { act, window, document, button, click } = await openReview(t, [queue('15/16'), sample, open, open]);
    await click(label);
    const input = document.querySelector('input:not([data-testid])');
    input.focus();
    await act(() => {
      input.value = '١١٠';
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    assert.equal(button('حفظ').disabled, false);
    const press = (key) => act(() => input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })));
    await press('Escape');
    assert.equal(document.activeElement, input);
    assert.equal(input.value, '');
    assert.equal(button('حفظ'), undefined);
    assert.equal(button(label).getAttribute('aria-expanded'), 'false');
    await press('Enter');
    assert.equal(document.activeElement, input);
    assert.equal(button('حفظ').disabled, true);
  });
}

test('a partner can review an attached clip from Today without a dead upload action', async (t) => {
  const sample = checked(0, 3);
  Object.assign(sample.checklist, { viviaProgress: 15 / 16, viviaReady: false, viviaMissing: ['EDITED_VIDEO'] });
  const empty = { ...sample, options: { canUpload: false, version: '', items: [] } };
  const attached = { ...sample, options: { canUpload: false, version: '', items: [{ id: 'clip', name: 'جولة', usable: true }] } };
  const ready = { ...sample, checklist: { ...sample.checklist, viviaReady: true, viviaProgress: 1, viviaMissing: [] } };
  const { click, button, document } = await openReview(t, [queue('15/16'), sample, empty, attached, ready, queue('16/16')]);
  await click('ناقص فيديو متعدل');
  assert.equal(button('ارفع فيديو متعدل'), undefined);
  assert.equal(button('خلي الملف عام لفيفيا'), undefined);
  assert.match(document.body.textContent, /مفيش ملف مناسب/);
  assert.match(document.body.textContent, /صلاحية الرفع/);
  await click('إقفل ناقص فيديو متعدل');
  await click('ناقص فيديو متعدل');
  assert.equal(button('ارفع فيديو متعدل'), undefined);
  assert.ok(button('راجع جولة'));
  await click('خلي الملف عام لفيفيا');
  assert.match(document.body.textContent, /16\/16/);
});
