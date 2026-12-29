import assert from 'node:assert/strict';

import { randomUUID } from 'node:crypto';

import { untilServer } from './api.mjs';
import { SAMPLE_LISTING } from './listing-media.mjs';

export const checkShootBrief = async ({ owner, partner, id, route, shot, gql, removeEventsAbout }) => {
  const target = { campaignId: id, listingId: SAMPLE_LISTING };
  const request = (account, body = { action: 'read' }) => route('/shoot-brief', { ...target, ...body }, account);
  const read = async (account) => {
    const reply = await request(account);
    assert.equal(reply.ok, true, reply.reason);
    assert.doesNotMatch(JSON.stringify(reply), /bottomPrice|ownerId|phones|https?:|0109999|عداد غاز متركب/);
    return reply;
  };
  const before = await read('owner');
  assert.equal(before.revision, 0);
  assert.equal(before.evidence.terms, null);
  assert.equal(before.evidence.price, '١٬٨٠٠٬٠٠٠ جنيه');
  assert.ok(before.evidence.asked.includes('terms'));
  const stale = { action: 'save', draft: before.draft, revision: before.revision, evidenceKey: before.evidenceKey };
  for (const seat of ['agent', 'outsider']) {
    for (const body of [{ action: 'read' }, stale]) {
      assert.deepEqual(await request(seat, body), { ok: false, reason: 'forbidden' });
    }
  }
  const field = (page, key) => page.getByTestId('marketing-card-' + id).getByTestId('shoot-' + key);
  const open = async (page) => {
    await field(page, 'brief-' + id).press('Enter');
    await field(page, 'hook1').waitFor();
    assert.equal(await field(page, 'hook1').evaluate((el) => getComputedStyle(el).direction), 'rtl');
  };
  const input = (key) => field(owner, key);
  await open(owner);
  assert.equal(await input('hook1').inputValue(), '');
  const question = randomUUID();
  const filter = `{ id: { eq: "${question}" } }`;
  try {
    await gql(`mutation { createListingQuestion(data: {
      id: "${question}", listingId: "${SAMPLE_LISTING}", question: "الدور كام؟", answer: "خاص 01099990000"
    }) { id } }`);
    const changed = await read('owner');
    assert.ok(changed.evidence.asked.includes('floor'));
    assert.deepEqual(await request('owner', stale), { ok: false, reason: 'conflict' });
    await input('price').click();
    await input('error').filter({ hasText: 'اتغيّرت' }).waitFor();
    assert.equal(await input('price').count(), 0);
    await owner.route('**/s/shoot-brief', (intercept) => intercept.fulfill({
      json: { ok: false, reason: 'failed' },
    }), { times: 1 });
    await input('reload').click();
    await input('error').filter({ hasText: 'مقدرناش' }).waitFor();
    assert.equal(await input('price').count(), 0);
    console.log('     changed evidence hidden on reveal and after a simulated failed reload');
  } finally {
    await gql(`mutation { deleteListingQuestions(filter: ${filter}) { id } }`);
    await removeEventsAbout([question]);
    assert.equal((await gql(`{ listingQuestions(filter: ${filter}) { totalCount } }`)).listingQuestions.totalCount, 0);
  }
  assert.deepEqual(await read('owner'), before);
  console.log('     new buyer question invalidated a stale save, private answer excluded, temporary question removed');
  await input('reload').click();
  await input('price').waitFor();
  assert.equal(await input('hook1').inputValue(), '');
  const manual = 'تعالى نبدأ من باب الشقة وناخد لفة سوا.';
  await input('script').fill(manual);
  await input('save').click();
  await untilServer('manual script without assistance', () => read('dad'), {
    revision: 1, draft: { script: manual, hook1: '', suggestions: false },
  });
  await owner.reload();
  await open(owner);
  await input('focus').selectOption('light');
  await input('suggestions').click();
  await input('regenerate-hook2').waitFor();
  const hooks = await Promise.all(['hook1', 'hook2', 'hook3'].map((key) => input(key).inputValue()));
  assert.equal(new Set(hooks).size, 3);
  assert.ok(hooks.every(Boolean));
  assert.match(hooks[0], /النور/);
  assert.match(hooks[1], /غاز|الدفع/);
  assert.match(await input('shot-2').innerText(), /غاز/);
  for (const key of ['page', 'reel', 'cover']) assert.ok(await input(key).inputValue());
  assert.equal(await input('script').inputValue(), manual);
  assert.match(await input('price').innerText(), /مصدر السعر.*١٬٨٠٠٬٠٠٠/);
  await input('price').click();
  assert.match(await input('listing').innerText(), /السعر المطلوب في العرض.*آخر تأكيد/);
  const [listing] = await Promise.all([owner.waitForEvent('popup'), input('listing').click()]);
  try {
    await listing.waitForURL((url) => url.pathname.endsWith('/object/listing/' + SAMPLE_LISTING));
    await listing.getByText('بيع شقة وسط البلد (عينة)', { exact: true }).first().waitFor();
  } finally {
    await listing.close();
  }
  assert.equal(await input('script').inputValue(), manual);
  assert.ok(await owner.getByTestId('marketing-week').isDisabled());
  await shot(owner, 'shoot-brief-source');
  await input('terms').click();
  const answer = await input('terms-answer').innerText();
  assert.match(answer, /تأكيد|نتأكد|نأكد/);
  assert.doesNotMatch(answer, /ينفع التقسيط|مش متاح/);
  const edited = 'إيه أول حاجة بتدور عليها في شقتك؟';
  await input('hook1').clear();
  assert.equal(await input('hook1').inputValue(), '');
  await input('hook1').fill(edited);
  await input('regenerate-hook1').and(owner.locator(':disabled')).waitFor();
  await input('regenerate-hook2').press('Enter');
  const other = await untilServer('regenerated opening', () => input('hook2').inputValue(), (text) => !!text && text !== hooks[1]);
  assert.notEqual(other, hooks[1]);
  assert.equal(await input('hook1').inputValue(), edited);
  await input('shot-0').click();
  await input('suggestions').click();
  await input('regenerate-hook2').waitFor({ state: 'hidden' });
  await input('save').click();
  const saved = await untilServer('second shared revision with suggestions off', () => read('dad'), {
    revision: 2, draft: { suggestions: false, hook1: edited, hook2: other, hook3: hooks[2], script: manual },
  });
  assert.equal(saved.draft.shots[0], true);
  assert.deepEqual(await request('dad', stale), { ok: false, reason: 'conflict' });
  await open(partner);
  assert.equal(await field(partner, 'hook1').inputValue(), edited);
  assert.equal(await field(partner, 'hook2').inputValue(), other);
  assert.equal(await field(partner, 'script').inputValue(), manual);
  assert.match(await field(partner, 'revision').innerText(), /2$/);
  await shot(partner, 'shoot-brief-shared');
  await field(partner, 'hook1').scrollIntoViewIfNeeded();
  await shot(partner, 'shoot-brief-hooks');
  await field(partner, 'hook2').press('Escape');
  await field(partner, 'hook2').waitFor({ state: 'hidden' });
  assert.deepEqual(await read('owner'), saved);
  await field(partner, 'brief-' + id).and(partner.locator(':focus')).waitFor();
  console.log('     Downtown manual script, three hooks, price source, open installments, edited and regenerated hooks, shared revision 2 with suggestions off, stale write and restricted roles refused');
};
