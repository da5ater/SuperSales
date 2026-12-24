import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { checkTaskActions, stableRankedHeights } from './decisions.mjs';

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

const actionRow = (key) => {
  const { window } = new JSDOM(`
    <button data-testid="today-run-retry">تخطي</button>
    <div data-testid="task-actions">
      <button data-testid="decision-call-buyer">ملف المكالمة</button>
      <button data-testid="decision-edit-${key}">تعديل</button>
      <button>تخطي</button><button>أجّل</button>
    </div>`, { runScripts: 'outside-only' });
  const row = window.document.body;
  const check = window.eval('(' + checkTaskActions.toString() + ')');
  return {
    actions: row.lastElementChild,
    verify: (options) => check(row, { key, personId: 'buyer', ...options }),
  };
};

test('close, booking and viewing require four specific actions despite independent health controls', () => {
  for (const key of ['crm.lead.close.task', 'crm.booking.today.buyer', 'crm.viewing.toBook.buyer']) {
    const { actions, verify } = actionRow(key);
    verify();
    actions.insertAdjacentHTML('beforeend', '<button hidden>كلمته</button>');
    assert.throws(() => verify(), /unexpected actions/);
    actions.lastElementChild.remove();
    actions.children[2].textContent = 'كلمته';
    assert.throws(() => verify(), /تخطي/);
  }
});

test('same-size rows cannot substitute task and person identities or disable snooze', () => {
  const { actions, verify } = actionRow('crm.lead.close.task');
  actions.firstElementChild.dataset.testid = 'decision-call-task';
  assert.throws(() => verify(), /decision-call-buyer/);
  actions.firstElementChild.dataset.testid = 'decision-call-buyer';
  actions.children[1].dataset.testid = 'decision-edit-buyer';
  assert.throws(() => verify(), /decision-edit-crm.lead.close.task/);
  actions.children[1].dataset.testid = 'decision-edit-crm.lead.close.task';
  actions.lastElementChild.disabled = true;
  assert.throws(() => verify(), /أجّل/);
});

test('nudge and escalation require approval and correction alongside the person actions', () => {
  for (const step of ['nudge', 'escalation']) {
    const { actions, verify } = actionRow('crm.lead.' + step + '.task');
    const reminder = { approve: 'كلمته', reminder: true };
    assert.throws(() => verify(reminder), /كلمته/);
    actions.insertAdjacentHTML('afterbegin', '<button>كلمته</button>');
    assert.throws(() => verify(reminder), /التذكير ده غلط/);
    actions.insertAdjacentHTML('beforeend', '<button>التذكير ده غلط · من غير تسجيل مكالمة</button>');
    verify(reminder);
  }
});
