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
      // Let the host serialize each event immediately, then deliver the whole
      // burst before the worker can render a new set of handlers.
      let queued;
      window.batchEvents = (send) => {
        queued = [];
        send();
        const events = queued;
        queued = undefined;
        for (const dispatch of events) dispatch();
      };
      window.renderElement = (type, props, ...kids) => {
        if (type !== 'input' && type !== 'button') return createElement(type, props, ...kids);
        const forwarded = { ...props };
        for (const key of ['onClick', 'onKeyDown', 'onInput', 'onChange']) {
          if (props?.[key]) forwarded[key] = event => {
            if (queued) queued.push(() => props[key](event));
            else props[key](event);
          };
        }
        return createElement(type === 'input' ? Input : type, forwarded, ...kids);
      };
      const root = createRoot(document.querySelector('main'));
      window.act = act;
      window.mountInput = (props) => root.render(createElement(Input, props));
      window.mount = () => root.render(createElement(Decisions));
      window.unmount = () => root.unmount();
    `,
  },
  external: ['src/pulse/live', 'twenty-sdk/define', 'twenty-sdk/front-component', 'src/front-components/app-route', 'src/ids'],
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
  checklist: { property: { id: 'flat', propertyType: 'APARTMENT', floor, rooms }, editable: ['floor', 'rooms'] },
});

async function openReview(t, replies, expand = true) {
  const calls = [];
  const { window } = new JSDOM('<main></main>', { runScripts: 'outside-only' });
  window.setImmediate = setImmediate;
  const channels = [];
  window.MessageChannel = class extends MessageChannel {
    constructor() { super(); channels.push(this); }
  };
  window.IS_REACT_ACT_ENVIRONMENT = true;
  window.require = () => ({
    useFrontComponentExecutionContext: (select) => select({ locale: 'ar-SA' }),
    listenToObject: ({ objectNames, onEvent, onConnected }) => {
      if (objectNames.includes('call')) {
        window.onCall = onEvent;
        window.reconnect = onConnected;
      }
      return () => {};
    }, apiUrl: () => '',
    defineFrontComponent: ({ component }) => component, uid: () => '',
    enqueueSnackbar: () => {}, AppPath: { RecordShowPage: 'record' }, navigate: async (...args) => {
      if (window.onNavigate) return window.onNavigate(...args);
      throw new Error('denied');
    },
    callRoute: async (path, body) => {
      if (path === '/price-sources') {
        calls.push([path, body]);
        return window.priceReply ?? { sources: null };
      }
      if (path === '/family-intake') { window.familyReads = (window.familyReads ?? 0) + 1; return { ok: true, items: [] }; }
      if (path === '/type-questions') return { propertyId: 'flat', questions: [] };
      if (path === '/health') return { modules: [] };
      calls.push([path, body]);
      if (path === '/decisions' && body?.monthly === 'list') return { english: false, rows: [], canAct: false };
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return reply;
    },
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
  if (expand) await click('راجع الناقص');
  return { calls, act, button, click, edit, save, document, window };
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

test('the next digit replaces the cancelled edit before the worker replies', async (t) => {
  const { act, document, window } = await openReview(t, [queue('13/16'), checked()]);
  for (const [saved, cancelled, next, expected] of [['', '8', '0', '0'], ['3', '2', '٥', '3٥'], ['12', '٨', '8', '182']]) {
    const events = [];
    const render = (value, revision = '1') => act(() => window.mountInput({
      value, 'data-escape-value': saved, 'data-reset-key': saved + '-' + revision,
      onKeyDown: event => events.push(event),
    }));
    await render(saved);
    const input = document.querySelector('input');
    input.focus();
    input.value = cancelled;
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    input.setRangeText(next, input.selectionStart, input.selectionEnd, 'end');
    assert.equal(input.value, expected);
    assert.equal(events[0].value, saved);
    for (const echo of [cancelled, saved, expected]) {
      await render(echo);
      assert.equal(input.value, expected);
      assert.equal(document.activeElement, input);
    }
    await render(saved, '2');
    assert.equal(input.value, saved);
  }
});

test('Escape leaves unrelated and locked host inputs alone', async (t) => {
  const { act, document, window } = await openReview(t, [queue('13/16'), checked()]);
  for (const props of [{}, { 'data-escape-value': '3', 'data-reset-key': '1', readOnly: true }]) {
    await act(() => window.mountInput({ value: '8', onKeyDown: () => {}, ...props }));
    const input = document.querySelector('input');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(input.value, '8');
  }
});

test('only the post-Escape digits reach the linked property', async (t) => {
  const { act, calls, click, document, window } = await openReview(t, [
    queue('13/16'), checked(), checked(0), queue('14/16'), checked(0, 3), queue('15/16'),
  ]);
  for (const [field, cancelled, next] of [['floor', '8', '0'], ['rooms', '٢', '٣']]) {
    const input = document.querySelector('[data-testid="repair-' + field + '"]');
    await act(() => {
      input.focus();
      input.value = cancelled;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      input.setRangeText(next, input.selectionStart, input.selectionEnd, 'end');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    assert.equal(input.value, next);
    assert.equal(document.activeElement, input);
    await click('حفظ');
  }
  assert.deepEqual(calls.filter(([, body]) => body.action === 'save')
    .map(([, body]) => [body.field, body.prior, body.value, body.propertyId]),
  [['floor', null, 0, 'flat'], ['rooms', null, 3, 'flat']]);
});

test('immediate Enter saves the new input once and Escape alone cannot submit', async (t) => {
  const { act, calls, document, window } = await openReview(t, [
    queue('14/16'), checked(0), checked(4), queue('14/16'),
  ]);
  const input = document.querySelector('[data-testid="repair-floor"]');
  const key = key => input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
  const type = digit => {
    input.setRangeText(digit, input.selectionStart, input.selectionEnd, 'end');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  await act(() => {
    input.focus();
    input.select();
    type('8');
    key('Escape');
    key('Enter');
    type('4');
    assert.equal(input.value, '04');
    key('Enter');
    key('Enter');
  });
  assert.deepEqual(calls.filter(([, body]) => body.action === 'save')
    .map(([, body]) => [body.prior, body.value]), [[0, 4]]);
  assert.equal(input.value, '4');
});

for (const field of ['floor', 'rooms']) {
  test('queued ' + field + ' caret click keeps the replacement through rapid Enter', async (t) => {
    const { act, calls, document, window } = await openReview(t, [
      queue('14/16'), checked(0), field === 'floor' ? checked(4) : checked(0, 4), queue('15/16'),
    ]);
    const input = document.querySelector('[data-testid="repair-' + field + '"]');
    const key = key => input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
    const type = digit => {
      input.setRangeText(digit, input.selectionStart, input.selectionEnd, 'end');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    await act(() => window.batchEvents(() => {
      input.focus();
      input.select();
      type('8');
      key('Escape');
      type('٤');
      input.click();
      assert.equal(input.value, field === 'floor' ? '0٤' : '٤');
      key('Enter');
      key('Enter');
    }));
    assert.deepEqual(calls.filter(([, body]) => body.action === 'save')
      .map(([, body]) => [body.field, body.value]), [[field, 4]]);
  });
}

test('a queued save cannot submit a cancelled or retargeted draft', async (t) => {
  const { act, button, calls, document, edit, window } = await openReview(t, [
    queue('13/16'), checked(), checked(null, 3), queue('14/16'),
  ]);
  const floor = await edit('floor', '8');
  const staleSave = button('حفظ');
  const rooms = document.querySelector('[data-testid="repair-rooms"]');
  const key = (input, key) => input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
  await act(() => window.batchEvents(() => {
    key(floor, 'Escape');
    staleSave.click();
    key(floor, 'Enter');
  }));
  assert.equal(calls.filter(([, body]) => body.action === 'save').length, 0);
  assert.equal(rooms.disabled, false);
  await act(() => window.batchEvents(() => {
    floor.click();
    key(floor, 'Escape');
    rooms.focus();
    rooms.value = '٣';
    rooms.dispatchEvent(new window.Event('input', { bubbles: true }));
    rooms.click();
    key(floor, 'Enter');
    key(rooms, 'Enter');
    key(rooms, 'Enter');
  }));
  assert.deepEqual(calls.filter(([, body]) => body.action === 'save')
    .map(([, body]) => [body.field, body.value]), [['rooms', 3]]);
});

test('immediate Escape restores the remote floor and rooms before another edit', async (t) => {
  const { act, calls, document, window, button } = await openReview(t, [queue('13/16'), checked(null, 3)]);
  for (const [field, typed, expected] of [['floor', '8', ''], ['rooms', '٨', '3'], ['floor', '٨', '']]) {
    const input = document.querySelector('[data-testid="repair-' + field + '"]');
    await act(() => {
      input.focus();
      input.click();
      input.value = typed;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    assert.equal(input.value, expected);
    assert.equal(document.activeElement, input);
    assert.equal(button('إلغاء'), undefined);
  }
  assert.deepEqual(calls.slice(1).map(([, body]) => body.action), ['read']);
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

test('preview and Escape keep a floor draft and its original save guard', async (t) => {
  const sample = checked();
  sample.checklist.viviaMissing = ['FLOOR', 'ROOMS', 'EDITED_VIDEO'];
  const options = { canUpload: true, items: [{ id: 'video', name: 'جولة', usable: true, previewUrl: 'https://office.test/garden.mp4' }] };
  const pending = Promise.withResolvers();
  const { click, edit, document, window, act, calls, button } = await openReview(t, [
    queue('13/16'), sample, pending.promise, { ...checked(4), options }, checked(0), queue('14/16'),
  ]);
  const input = await edit('floor', '٠');
  const hint = [...document.querySelectorAll('[role="status"]')].find((node) => node.textContent.includes('Escape'));
  const opener = button('ناقص فيديو متعدل');
  await act(() => opener.click());
  assert.ok(hint.isConnected);
  const style = window.getComputedStyle(hint);
  assert.equal(style.visibility, 'hidden');
  assert.notEqual(style.display, 'none');
  assert.equal(input.value, '٠');
  assert.equal(input.readOnly, true);
  for (const action of [opener, button('حفظ'), button('إلغاء')]) assert.ok(action.disabled);

  await act(async () => pending.reject(new Error('offline')));
  assert.equal(window.getComputedStyle(hint).visibility, 'visible');
  assert.equal(input.value, '٠');
  assert.equal(input.readOnly, false);
  assert.equal(opener.disabled, false);
  await act(() => opener.click());
  assert.equal(document.querySelector('video').src, 'https://office.test/garden.mp4');
  assert.equal(button('خلي الملف عام').disabled, true);
  assert.equal(button('ارفع فيديو متعدل').disabled, true);
  const review = button('راجع جولة');
  assert.equal(review.disabled, false);
  await act(() => review.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert.equal(document.querySelector('video'), null);
  assert.equal(input.value, '٠');
  await click('حفظ');
  assert.equal(calls.find(([, body]) => body.action === 'save')[1].prior, null);
});

test('the video action offers only reviewed attachments and refreshes Today after saving', async (t) => {
  const sample = checked(0, 3);
  Object.assign(sample.checklist, { viviaProgress: 15 / 16, viviaReady: false, viviaMissing: ['EDITED_VIDEO'] });
  sample.checklist.internalClip = 'Garden 13 · VIDEO';
  const options = { canUpload: true, items: [{ id: 'pending', name: 'ناقص' }, { id: 'video', name: sample.checklist.internalClip, usable: true, previewUrl: 'https://office.test/garden.mp4' }], version: 'one' };
  const ready = { ...sample, checklist: { ...sample.checklist, viviaProgress: 1, viviaReady: true, viviaMissing: [] } };
  const { click, document, button } = await openReview(t, [queue('15/16'), sample, { ...sample, options }, ready, queue('16/16')]);
  assert.equal(button('ناقص فيديو متعدل'), undefined);
  assert.match(document.body.textContent, /Garden 13 · VIDEO/);
  await click('راجع الفيديو المتعدل');
  assert.ok(button('إقفل مراجعة الفيديو المتعدل'));
  assert.match(document.body.textContent, /محتاج ملف وبصمة/);
  assert.ok(button('راجع Garden 13 · VIDEO'));
  assert.equal(document.querySelector('video[controls]').src, 'https://office.test/garden.mp4');
  assert.match(document.body.textContent, /مفيش إرسال أو نشر/);
  assert.equal([...document.querySelectorAll('button')].filter((b) => b.textContent.includes('خلي الملف عام')).length, 1);
  await click('خلي الملف عام');
  assert.match(document.body.textContent, /16\/16/);
  assert.equal(button('ناقص فيديو متعدل'), undefined);
});

test('Garden withdrawal names one offer, cancels locally and submits only the reviewed revision', async (t) => {
  const sample = checked();
  Object.assign(sample.checklist, {
    id: 'one', name: 'Garden · بيع', status: 'AVAILABLE', propertyId: 'flat', updatedAt: 'revision-1', replyScope: 'member',
    canManageReplies: true, canChangeStatus: true, confirmationFresh: true, limitedReplies: 'off:one', repliesEnabled: false,
    viviaProgress: 13 / 16, viviaReady: false, viviaMissing: ['FLOOR', 'ROOMS', 'EDITED_VIDEO'],
  });
  const { click, button, document, calls, act, window } = await openReview(t, [
    queue('13/16'), sample, { ok: false, reason: 'changed' },
  ]);
  assert.match(document.body.textContent, /فيفيا موقوفة/);
  assert.ok(button('رد بالمعلومات المؤكدة'));
  const reads = calls.length;
  await click('اسحب العرض ده');
  assert.match(button('أكّد السحب').parentElement.textContent, /Garden · بيع.*التسويق وردود فيفيا/);
  await click('إلغاء');
  assert.equal(button('أكّد السحب'), undefined);
  await click('اسحب العرض ده');
  const confirm = button('أكّد السحب');
  await act(() => confirm.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert.equal(button('أكّد السحب'), undefined);
  assert.equal(calls.length, reads);
  await click('اسحب العرض ده');
  await click('أكّد السحب');
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1)[1])), {
    listingId: 'one', action: 'withdrawOffer', prior: 'off:one', propertyId: 'flat', replyScope: 'member',
    updatedAt: 'revision-1', status: 'AVAILABLE', confirmedName: 'Garden · بيع', stopMarketingAndReplies: true,
  });
  assert.equal(button('أكّد السحب'), undefined);
  assert.match(document.body.textContent, /البيانات اتغيرت/);
  assert.ok(button('راجع تاني'));
});

test('an expired grant is blocked until reconfirmation, distinct from an explicit pause', async (t) => {
  const sample = checked();
  Object.assign(sample.checklist, {
    id: 'one', name: 'Garden', status: 'AVAILABLE', propertyId: 'flat', canManageReplies: true,
    confirmationFresh: false, limitedReplies: 'on:one', repliesEnabled: true,
  });
  const { document, button } = await openReview(t, [queue('13/16'), sample]);
  assert.match(document.body.textContent, /الردود متعطلة مؤقتًا/);
  assert.match(document.body.textContent, /الردود ممكن ترجع تلقائيًا/);
  assert.doesNotMatch(document.body.textContent, /فيفيا مش هترد حتى/);
  assert.ok(button('وقّف فيفيا'));
});

test('a saved grant can be paused even after unlinking the property', async (t) => {
  const sample = checked();
  Object.assign(sample.checklist, { id: 'one', propertyId: null, property: null, status: 'AVAILABLE',
    canManageReplies: true, limitedReplies: 'on:one', repliesEnabled: false });
  const { button } = await openReview(t, [queue('13/16'), sample]);
  assert.equal(button('وقّف فيفيا').disabled, false);
  assert.equal(button('رد بالمعلومات المؤكدة'), undefined);
});

test('a restricted seat cannot change permission or withdraw the offer', async (t) => {
  const { button } = await openReview(t, [queue('13/16'), checked()]);
  for (const action of ['رد بالمعلومات المؤكدة', 'وقّف فيفيا', 'اسحب العرض ده', 'رجّع العرض وفيفيا موقوفة']) {
    assert.equal(button(action), undefined);
  }
});

test('an operator asks and accepts twice from Today without losing the question source', async (t) => {
  const sample = checked();
  Object.assign(sample.checklist, { canManageReplies: true, limitedReplies: 'on:one', repliesEnabled: true });
  const item = { id: 'q', version: '1', topic: 'floor', question: 'الدور كام؟', origin: 'محادثة تجريبية', waiters: [] };
  const pending = { rows: [item], pendingId: 'q', pendingToken: 'q-token', reply: 'الدور لسه مش متأكد عندي.' };
  const accepted = { rows: [{ ...item, waiters: [{ conversation: 'one', words: [item.question], owner: 'محمود' }] }] };
  const { click, button, document, calls } = await openReview(t, [queue('13/16'), sample, { rows: [] }, pending, pending, accepted, pending, accepted]);
  await click('راجع الأسئلة');
  const accept = 'اطلب من المكتب تأكيد الدور';
  await click('اسأل فيفيا');
  assert.match(button(accept).closest('[role="status"]').textContent, /الدور كام؟/);
  const beforeDecline = calls.length;
  await click('رفض');
  assert.equal(calls.length, beforeDecline);
  assert.equal(button(accept), undefined);
  assert.match(document.body.textContent, /مفيش متابعة جديدة ومفيش رسالة اتبعتت/);
  for (let i = 0; i < 2; i++) {
    await click('اسأل فيفيا');
    assert.match(document.body.textContent, /الدور لسه مش متأكد/);
    await click(accept);
    assert.equal(calls.at(-1)[1].value.version, 'q-token');
    assert.ok(button('افتح مصدر السؤال'));
    assert.equal(document.body.textContent.match(/متابعة مفتوحة/g)?.length, 1);
    assert.match(document.body.textContent, /متابعة مفتوحة · الدور كام؟ · المسؤول محمود/);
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

test('a failed initial load can retry into slow and then empty without a permanent spinner', async (t) => {
  const slow = Promise.withResolvers();
  const { act, click, document } = await openReview(t, [new Error('offline'), slow.promise], false);
  assert.doesNotMatch(document.body.textContent, /بحمّل القرارات/);
  await click('حاول تاني');
  assert.match(document.body.textContent, /بحمّل القرارات/);
  await act(async () => slow.resolve({ items: [], total: 0 }));
  assert.match(document.body.textContent, /مفيش قرارات/);
});

test('rapid action clicks submit once and a denial survives failed refresh', async (t) => {
  const delayed = Promise.withResolvers();
  const { act, button, calls, document } = await openReview(t, [queue('13/16'), delayed.promise, new Error('offline')], false);
  const skip = button('تخطي');
  await act(() => { skip.click(); skip.click(); });
  assert.equal(calls.length, 2);
  await act(async () => delayed.resolve({ ok: false, reason: 'ممنوع' }));
  assert.match(document.body.textContent, /ممنوع/);
  assert.ok(button('تعديل'));
});

test('a draft blocks leaving the row until cancelled, including while a save is pending', async (t) => {
  const delayed = Promise.withResolvers();
  const { act, button, calls, edit, window } = await openReview(t, [queue('13/16'), checked(), delayed.promise, queue('14/16')]);
  const input = await edit('floor', '٠');
  for (const label of ['اقفل المراجعة', 'تعديل', 'تخطي', 'أجّل']) assert.ok(button(label).disabled, label);
  const press = (key) => input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
  await act(() => { press('Enter'); press('Enter'); });
  await act(() => press('Escape'));
  assert.equal(input.value, '٠');
  assert.equal(calls.length, 3);
  await act(async () => delayed.resolve(checked(0)));
  assert.equal(input.value, '0');
  assert.equal(button('تعديل').disabled, false);
});

for (const [current, expected] of [[0, '0'], [null, '٠'], [4, '٠']]) {
  test('a lost save reply reconciles against floor ' + current + ' without a second write', async (t) => {
    const { calls, button, click, save, document } = await openReview(t, [
      queue('13/16'), checked(), new Error('offline'), new Error('offline'), checked(current), queue('14/16'),
    ]);
    await save('floor', '٠');
    assert.ok(button('حفظ').disabled);
    await click('راجع تاني');
    await click('راجع تاني');
    assert.deepEqual(calls.filter(([path]) => path === '/listing-repair').map(([, body]) => body.action), ['read', 'save', 'read', 'read']);
    assert.equal(document.querySelector('[data-testid="repair-floor"]').value, expected);
    if (current === null) assert.equal(button('حفظ').disabled, false);
    if (current === 4) {
      assert.ok(button('حفظ').disabled);
      await click('إلغاء');
      assert.equal(document.querySelector('[data-testid="repair-floor"]').value, '4');
    }
  });
}

test('an unavailable record and a read-only fact both explain why editing is unavailable', async (t) => {
  const sample = checked(0, 3);
  sample.checklist.editable = ['rooms'];
  const { button, click, document } = await openReview(t, [queue('13/16'), sample]);
  assert.ok(document.querySelector('[data-testid="repair-floor"]').disabled);
  assert.match(document.body.textContent, /معندكش صلاحية تعديل الخانة/);
  assert.equal(button('تعديل').disabled, false);
  await click('تعديل');
  assert.match(document.body.textContent, /مقدرتش أفتح السجل/);
});

for (const method of ['Escape', 'إلغاء']) {
  test(method + ' after a lost save reply never presents the old floor as current', async (t) => {
    const { act, button, calls, click, document, save, window } = await openReview(t, [
      queue('13/16'), checked(1), new Error('offline'), checked(2),
    ]);
    await save('floor', '٢');
    const input = () => document.querySelector('[data-testid="repair-floor"]');
    if (method === 'Escape') {
      await act(() => input().dispatchEvent(new window.KeyboardEvent('keydown', { key: method, bubbles: true })));
    } else {
      await click(method);
    }
    assert.equal(input(), null);
    assert.match(document.body.textContent, /مقدرتش أتأكد من الحفظ/);
    assert.equal(button('راجع تاني').disabled, false);
    await click('راجع تاني');
    assert.equal(input().value, '2');
    assert.deepEqual(calls.slice(1).map(([, body]) => body.action), ['read', 'save', 'read']);
  });
}

test('a failed read after cancellation keeps the stale checklist hidden through denial', async (t) => {
  const { calls, click, document, save } = await openReview(t, [
    queue('13/16'), checked(1), new Error('offline'), new Error('offline'), { ok: false, reason: 'access' },
  ]);
  await save('floor', '٢');
  await click('إلغاء');
  for (const reason of [/المراجعة فشلت/, /معندكش صلاحية/]) {
    await click('راجع تاني');
    assert.equal(document.querySelector('[data-testid="repair-floor"]'), null);
    assert.match(document.body.textContent, reason);
  }
  assert.deepEqual(calls.slice(1).map(([, body]) => body.action), ['read', 'save', 'read', 'read']);
});

test('a matching value on another property never confirms the lost save', async (t) => {
  const relinked = checked(2);
  relinked.checklist.property.id = 'other';
  const { button, calls, click, document, save } = await openReview(t, [
    queue('13/16'), checked(1), new Error('offline'), relinked,
  ]);
  await save('floor', '٢');
  await click('راجع تاني');
  assert.match(document.body.textContent, /البيانات اتغيرت/);
  assert.doesNotMatch(document.body.textContent, /القيمة موجودة/);
  assert.equal(button('حفظ'), undefined);
  assert.deepEqual(calls.slice(1).map(([, body]) => body.action), ['read', 'save', 'read']);
});

test('a new reply closes the old snooze choices and both views show the same reminder', async (t) => {
  const reminder = version => ({ total: 1, items: [{ ...queue('متابعة').items[0], key: 'crm.followUp.due.one', version, module: 'crm',
    open: { subject: 'person', id: 'one' }, type: 'followUp.due', responseLine: version, dueAt: '2026-01-01T00:00:00Z' }] });
  const { act, click, document, window, calls, button } = await openReview(t, [reminder('before'), reminder('after')], false);
  const row = '[data-testid="decision-crm.followUp.due.one"]';
  assert.equal(window.familyReads, 1);
  assert.ok(document.querySelector('[data-testid="nurture-open"]'));
  assert.equal(document.querySelectorAll('[data-testid="today-board"] ' + row).length, 1);
  await click('قائمة بالأولوية');
  assert.equal(document.querySelectorAll('[data-testid="today-list"] ' + row).length, 1);
  await click('أجّل');
  assert.equal(button('ساعة'), undefined);
  await click('مستني رد العميل');
  assert.ok(button('ساعة'));
  await act(async () => {
    window.onCall();
    await new Promise(resolve => setTimeout(resolve, 1300));
  });
  assert.match(document.querySelector(row).textContent, /after/);
  assert.equal(button('ساعة'), undefined);
  assert.deepEqual(calls.map(([path]) => path), ['/decisions', '/decisions']);
});

test('a second snooze and reconnect reconcile without reloading the page or replacing a live listing draft', async (t) => {
  const reminder = { ...queue('متابعة').items[0], key: 'crm.followUp.due.one', type: 'followUp.due', module: 'crm',
    version: 'reply', open: { subject: 'person', id: 'one' }, responseLine: 'رد العميل' };
  const revived = { items: [reminder, ...queue('13/16').items], total: 2 };
  const deferred = { ...queue('13/16'), history: [{ key: reminder.key, line: 'متابعة', note: 'طلب وقت تاني', at: new Date().toISOString() }] };
  const slow = Promise.withResolvers();
  const { act, window, document, calls, edit, click } = await openReview(t, [queue('13/16'), checked(), slow.promise, deferred, revived]);
  const input = await edit('floor', '٣');
  const row = () => document.querySelector('[data-testid="decision-crm.followUp.due.one"]');
  const settle = async (fire) => act(async () => { fire(); await new Promise(resolve => setTimeout(resolve, 1350)); });
  await settle(() => window.onCall({ objectNameSingular: 'call', action: 'CREATED' }));
  await settle(() => {
    for (let i = 0; i < 10; i++) window.onCall({ objectNameSingular: 'decisionMark', action: 'UPDATED' });
  });
  assert.equal(calls.filter(([path]) => path === '/decisions').length, 2);
  await act(async () => slow.resolve(revived));
  assert.ok(row());
  await settle(() => {});
  assert.equal(row(), null);
  await click('سجل التذكيرات');
  assert.match(document.body.textContent, /طلب وقت تاني/);
  await settle(() => window.reconnect());
  assert.ok(row());
  assert.equal(document.querySelector('[data-testid="repair-floor"]'), input);
  assert.equal(input.value, '٣');
  assert.equal(calls.filter(([path]) => path === '/decisions').length, 4);
});

const pageQuestion = (version, trialReviewKey = 'question-a') => ({
  items: [{ ...queue('من البوست').items[0], key: 'posts.page.question.a', recordId: 'a', module: 'posts',
    type: 'page.question', version, commentUrl: 'https://example.org/comment', trialReply: 'mapping', trialReviewKey,
    open: { subject: 'post', id: 'post' }, line: 'بكام؟' }], total: 1,
});
const preview = { message: 'معاينة', revision: 'price-a', text: 'السعر المطلوب', parent: '456_789' };
const receipt = { message: 'تم الرد', parent: '456_789', receipt: '456_900' };

test('a read-only preview cannot be approved and a withdrawn approval never delivers', async (t) => {
  const { act, click, button, calls, window } = await openReview(t, [pageQuestion('original'), { ...preview, revision: undefined }, preview], false);
  await click('راجع الرد التجريبي');
  assert.equal(button('اعتمد المسودة'), undefined);
  await click('راجع الرد التجريبي');
  await click('اعتمد المسودة');
  assert.ok(button('جرّب الرد محليًا'));
  await act(() => window.batchEvents(() => {
    button('إلغاء الاعتماد').click();
    button('جرّب الرد محليًا').click();
  }));
  assert.equal(button('جرّب الرد محليًا'), undefined);
  assert.equal(calls.filter(([, body]) => body.action === 'deliver').length, 0);
});

test('a claim during delivery and a late queue refresh preserve one exact Page receipt', async (t) => {
  const pending = Promise.withResolvers();
  const { act, click, calls, document, button, window } = await openReview(t, [
    pageQuestion('original'), preview, pending.promise, pageQuestion('claim'), pageQuestion('sent'), receipt, pageQuestion('changed', 'new-terms'),
  ], false);
  await click('راجع الرد التجريبي');
  await click('اعتمد المسودة');
  const deliver = button('جرّب الرد محليًا');
  await act(() => { deliver.click(); deliver.click(); });
  await click('تحديث');
  await act(async () => pending.resolve(receipt));
  assert.match(document.body.textContent, /رقم الرد.*456_900/);
  await act(async () => {
    window.onCall({ objectNameSingular: 'listingQuestion', action: 'UPDATED' });
    await new Promise(resolve => setTimeout(resolve, 1350));
  });
  assert.match(document.body.textContent, /رقم الرد.*456_900/);
  await click('راجع الرد التجريبي');
  assert.match(document.body.textContent, /رقم الرد.*456_900/);
  assert.equal(calls.filter(([, body]) => body.action === 'deliver').length, 1);
  await click('تحديث');
  assert.doesNotMatch(document.body.textContent, /رقم الرد|456_900/);
});

test('a peer update invalidates a Page preview and a late response cannot cross changed terms', async (t) => {
  const pending = Promise.withResolvers();
  const { act, click, button, document } = await openReview(t, [
    pageQuestion('original'), preview, pageQuestion('peer'), pending.promise, pageQuestion('peer', 'different-price'),
  ], false);
  await click('راجع الرد التجريبي');
  assert.ok(button('اعتمد المسودة'));
  await click('تحديث');
  assert.equal(button('اعتمد المسودة'), undefined);
  await click('راجع الرد التجريبي');
  await click('تحديث');
  await act(async () => pending.resolve(receipt));
  assert.doesNotMatch(document.body.textContent, /رقم الرد|456_900|السعر المطلوب/);
});

test('a lost Page delivery response stays uncertain after a claim refresh', async (t) => {
  const { click, button, document } = await openReview(t, [
    pageQuestion('original'), preview, new Error('offline'), pageQuestion('claim'),
  ], false);
  await click('راجع الرد التجريبي');
  await click('اعتمد المسودة');
  await click('جرّب الرد محليًا');
  await click('تحديث');
  assert.match(document.body.textContent, /تعذّر التأكيد/);
  assert.equal(button('اعتمد المسودة'), undefined);
  assert.equal(button('هرد بنفسي'), undefined);
});

const listingReply = (total) => ({ sources: {
  listing: { id: 'flat', propertyId: 'home', name: 'شقة', askingPrice: { currencyCode: 'EGP', amountMicros: total * 1e6 } },
  home: null, deals: null, quotes: null, promotions: null, originals: null,
} });

test('a board call keeps both notes, selected flat and takeover across refresh, failed save and guarded exit', async (t) => {
  const item = { ...queue('').items[0], key: 'buyer', open: { subject: 'person', id: 'buyer' }, line: 'هالة', type: 'followUp.due' };
  const flat = { id: 'flat', name: 'شقة', live: true, kind: 'listing', status: 'NEW', fit: 'EXACT', propertyId: 'home', listingId: 'flat', total: 1900000, date: '2026-01-01' };
  const context = { token: 'same', person: { name: { firstName: 'هالة' } }, openQuestions: [{ id: 'viewing', listingId: 'flat', question: 'ينفع نعاين شقة وسط البلد بعد العصر؟', sightings: [], visits: [] }], history: [], canLog: true, canSetFollowUp: true,
    requests: [{ id: 'cash', name: 'كاش', areas: [], propertyTypes: [], matches: [flat, { ...flat, id: 'other', listingId: 'other', propertyId: 'second', total: 1700000 }] },
      { id: 'land', name: 'أرض', areas: [], propertyTypes: [], matches: [] }] };
  const answer = { ok: true, context };
  const { calls, act, button, document, window } = await openReview(t, [{ items: [item], total: 1 }, Error('offline'), answer, answer, answer, Error('reply lost'), answer], false);
  const find = (key) => document.querySelector('[data-testid="' + key + '"]');
  const press = (key) => act(async () => find(key).click());
  const type = (key, value) => act(() => {
    const input = find(key);
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await press('decision-call-buyer');
  assert.match(find('board-caller').textContent, /مقدرتش أحمّل/);
  await act(async () => button('تحديث').click());
  assert.ok(calls.some(([path, body]) => path === '/decisions' && body.monthly === 'list' && body.personId === 'buyer'));
  await press('call-start');
  await press('call-listing-flat');
  assert.ok(calls.some(([path, body]) => path === '/price-sources' && body.listingId === 'flat' && body.compare));
  assert.match(find('call-panel').textContent, /الأسعار مش متاحة/);
  assert.doesNotMatch(find('call-panel').textContent, /200,000|1,900,000/);
  window.priceReply = listingReply(1600000);
  await press('call-price');
  await press('call-price');
  assert.match(find('call-panel').textContent, /العرض اتغيّر/);
  assert.doesNotMatch(find('call-panel').textContent, /200,000|1,900,000/);
  window.priceReply = listingReply(1900000);
  await press('call-stop-other');
  await type('call-note', 'المصعد');
  await press('call-request-land');
  await type('call-note', 'مساحة الأرض');
  await press('call-takeover');
  await press('call-request-cash');
  assert.match(find('brief-question').textContent, /تعاين/);
  await press('call-layout');
  assert.match(find('call-side').textContent, /200,000/);
  await act(async () => button('رجوع للوحة').click());
  await act(async () => button('كمّل المكالمة').click());
  await act(async () => button('تحديث').click());
  assert.equal(find('call-note').value, 'المصعد');
  assert.match(find('call-stop-other').textContent, /شيل/);
  await press('call-outcome-CALL_BACK');
  assert.equal(find('call-save').disabled, true);
  await type('call-callback', '2031-01-01T10:00');
  await act(async () => { find('call-save').click(); find('call-save').click(); });
  assert.match(find('call-panel').textContent, /مقدرتش أتأكد/);
  assert.equal(find('call-note').value, 'المصعد');
  await press('call-save');
  const writes = calls.filter(([, body]) => body.command);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], writes[1]);
  const cmd = writes[1][1].command;
  assert.equal(cmd.manualTakeover, true);
  assert.equal(cmd.callback, '2031-01-01T10:00');
  assert.deepEqual(Array.from(cmd.intents, (w) => w.note), ['المصعد', 'مساحة الأرض']);
  assert.equal(find('call-save').disabled, true);
});

test('a call checks suggestions on entry and retries its original command after a lost reply and pause', async (t) => {
  const item = { ...queue('').items[0], key: 'buyer', open: { subject: 'person', id: 'buyer' }, line: 'هالة', type: 'followUp.due' };
  const answer = (token, options) => ({ ok: true, context: {
    token, person: { name: { firstName: 'هالة' } }, openQuestions: [], history: [], requests: [], canLog: true, scripts: { options, deals: [] },
  } });
  const option = { variableId: 'offer', versionId: 'v1', script: 'معاينة؟' };
  const { calls, act, document, button, window } = await openReview(t, [
    { items: [item], total: 1 }, answer('before', []), answer('start', [option]), Error('lost'),
    answer('refresh', [{ ...option, variableId: 'new', versionId: 'v2' }]), answer('saved', []),
  ], false);
  const find = (key) => document.querySelector('[data-testid="' + key + '"]');
  const press = (key) => act(async () => find(key).click());
  for (const key of ['decision-call-buyer', 'call-start', 'script-option-offer', 'call-outcome-SPOKE']) await press(key);
  await act(() => {
    find('script-words').value = 'تحبي تعايني؟';
    find('script-words').dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await press('call-save');
  await act(async () => button('تحديث').click());
  assert.equal(find('script-option-offer'), null);
  assert.equal(find('script-option-new'), null);
  assert.equal(find('call-save').disabled, true);
  await press('call-retry');
  const writes = calls.filter(([, body]) => body.command);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(writes[1][1].command.token, 'start');
  assert.equal(writes[1][1].command.script.words, 'تحبي تعايني؟');
  assert.equal(find('call-retry'), null);
  assert.match(find('call-save').textContent, /اتسجلت المكالمة/);
});

test('an offer needs fresh confirmation, fees stay with the wish and a closed request releases its note', async (t) => {
  const item = { ...queue('').items[0], key: 'buyer', open: { subject: 'person', id: 'buyer' }, line: 'هالة', type: 'followUp.due' };
  const flat = { id: 'f', name: 'الشقة', live: true, kind: 'listing', status: 'NEW', fit: 'EXACT', propertyId: 'home', listingId: 'flat', total: 1900000, date: '2026-01-01' };
  const wish = { id: 'cash', name: 'كاش', areas: [], propertyTypes: [], matches: [flat] };
  const land = { ...wish, id: 'land', matches: [{ ...flat, id: 'l', name: 'الأرض', listingId: 'land', propertyId: 'plot' }] };
  const context = { person: { name: { firstName: 'هالة' } }, openQuestions: [], history: [], canOffer: true, canLog: true,
    team: { tours: [], agents: [], editable: true }, requests: [wish, land] };
  const offered = { ...flat, previous: { id: 'offer', proposedAt: '2026-01-01', outcome: 'WAITING' } };
  const { act, button, calls, document, window } = await openReview(t, [{ items: [item], total: 1 }, { ok: true, context },
    { ok: true, context },
    { ok: true, context: { ...context, requests: [{ ...wish, matches: [offered] }, land] } },
    { ok: true, context: { ...context, requests: [land] } }], false);
  const find = (key) => document.querySelector('[data-testid="' + key + '"]');
  const press = (key) => act(async () => (find(key) ?? button(key)).click());
  const type = (key, value) => act(() => {
    find(key).value = value;
    find(key).dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  window.priceReply = listingReply(1900000);
  for (const key of ['decision-call-buyer', 'call-start', 'call-listing-flat', 'call-stop-flat']) await press(key);
  await type('call-note', 'حافظ على الملاحظة');
  await type('viewing-agreement', '650');
  await press('اتعرض عليها');
  await press('أيوه، سجّل العرض');
  assert.equal(button('أيوه، سجّل العرض'), undefined);
  assert.ok(button('سجّل عرض تاني'));
  assert.equal(calls.filter(([, body]) => body.offer).length, 1);
  for (const key of ['call-request-land', 'call-listing-land', 'call-stop-land']) await press(key);
  assert.equal(find('viewing-agreement').value, '');
  await press('call-request-cash');
  assert.equal(find('viewing-agreement').value, '650');
  await press('تحديث');
  await press('call-outcome-SPOKE');
  assert.equal(find('call-save').disabled, true);
  await press('احتفظ بالملاحظة');
  assert.equal(find('call-note').value, 'حافظ على الملاحظة');
  assert.equal(find('call-save').disabled, false);
  assert.equal(find('viewing-book'), null);
});

test('a concurrent floor save keeps the progressive draft cancellable and reveals the saved value', async (t) => {
  const { click, save, document, calls } = await openReview(t, [
    queue('13/16'), checked(), { ok: false, reason: 'changed' }, checked(4),
  ]);
  const field = key => document.querySelector('[data-testid="repair-' + key + '"]');
  await click('الناقص سؤال بسؤال');
  assert.equal(field('rooms'), null);
  await save('floor', '٠');
  await click('راجع تاني');
  assert.match(document.body.textContent, /القيمة اتغيّرت/);
  assert.equal(field('floor').value, '٠');
  assert.equal(field('save').disabled, true);
  await click('إلغاء');
  assert.equal(field('floor').value, '4');
  assert.equal(field('rooms').disabled, false);
  assert.equal(field('progressive').disabled, false);
  assert.equal(calls.filter(([, body]) => body.action === 'save').length, 1);
});

test('a newly missing floor cannot hide a recoverable room draft', async (t) => {
  const { click, save, document } = await openReview(t, [
    queue('14/16'), checked(2), new Error('offline'), checked(),
  ]);
  const field = key => document.querySelector('[data-testid="repair-' + key + '"]');
  await click('الناقص سؤال بسؤال');
  assert.equal(field('floor'), null);
  await save('rooms', '٣');
  await click('راجع تاني');
  assert.equal(field('rooms').value, '٣');
  assert.equal(field('save').disabled, false);
  await click('إلغاء');
  assert.equal(field('floor').disabled, false);
  assert.equal(field('rooms').value, '');
});

test('an untitled internal video still offers review', async (t) => {
  const sample = checked(0, 3);
  Object.assign(sample.checklist, { internalClip: '', viviaMissing: ['EDITED_VIDEO'] });
  const { button, document } = await openReview(t, [queue('15/16'), sample]);
  assert.ok(button('راجع الفيديو المتعدل'));
  assert.match(document.body.textContent, /فيديو من غير اسم/);
  assert.doesNotMatch(document.body.textContent, /مفيش فيديو متعدل/);
});

test('Today routes media back to each question separately for the same offer', async (t) => {
  const list = queue('15/16');
  for (const id of ['question-a', 'question-b']) {
    list.items.push({ ...list.items[0], key: 'listing.question:' + id, type: 'listing.question', recordId: id });
  }
  list.total = list.items.length;
  const sample = checked(0, 3);
  Object.assign(sample.checklist, { internalClip: 'Garden 13 · VIDEO', viviaMissing: ['EDITED_VIDEO'] });
  const options = { ...sample, options: { items: [{ id: 'video', name: sample.checklist.internalClip, usable: true }] } };
  const { act, window, document, calls } = await openReview(t, [list, sample, sample, sample, options, options, options], false);
  const find = (id, root = document) => root.querySelector('[data-testid="' + id + '"]');
  const rows = ['one', 'question-a', 'question-b'];
  for (const id of rows) await act(() => find('decision-repair-' + id).click());
  let opener;
  window.onNavigate = (_path, _params, _query, { state }) => {
    opener = find(state.repairControl, find('listing-repair-' + state.repairListingId));
  };
  for (const id of rows) {
    const row = find('decision-repair-' + id).closest('[data-testid^="decision-"]:not(button)');
    await act(() => find('repair-preview-open', row).click());
    const review = find('repair-review-video', row);
    await act(() => review.click());
    assert.equal(opener, review);
  }
  const requests = calls.filter(([path]) => path === '/listing-repair');
  assert.deepEqual(requests.map(([, body]) => body.listingId), Array(6).fill('one'));
});
