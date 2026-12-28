import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { appUid } from '../../../alameen/dev/app-id.mjs';
import { OURS, TEST, workspaceApi } from './api.mjs';
import { SAMPLE_LISTING } from './listing-media.mjs';
import { mediaRevisionSteps } from './media-revisions.mjs';

const path = '/marketing-enquiries';
const account = 'test-page-268';

async function publishTest({ campaignId, route }) {
  const send = async (action, fields = {}) => {
    const response = await route('/marketing-releases', { campaignId, action, ...fields }, 'owner');
    assert.ok(response.ok, action + ': ' + response.reason);
    return response.calendars[0];
  };
  const slot = {
    channel: 'FACEBOOK_PAGE', format: 'REEL', photoId: null, account,
    copy: 'شقة وسط البلد\nالسعر المعلن: 1800000 جنيه',
    cairo: new Date(Date.now() + 86400000).toISOString().slice(0, 10) + 'T12:00',
  };
  let calendar = await send('save', { revision: (await send('list')).revision, slot });
  for (const action of ['approve', 'simulate', 'reconcile']) {
    const { id, version } = calendar.entries[0];
    calendar = await send(action, { revision: calendar.revision, id, version });
  }
  const [entry] = calendar.entries;
  assert.equal(entry.status, 'CONFIRMED');
  assert.equal(entry.receipt.publisher, 'postiz-test');
  assert.equal(entry.receipt.listingId, SAMPLE_LISTING);
  return entry.receipt;
}

async function replay(env, context, afterAttendance) {
  const { owner, record, campaignId, keyApp, gql, route, metadata, shot, SERVER } = context;
  const { graphql, removeEventsAbout } = workspaceApi(env);
  const listing = async () => (await gql(`{ listing(filter:{id:{eq:"${SAMPLE_LISTING}"}}) {
    propertyId limitedReplies askingPrice { amountMicros currencyCode } } }`)).listing;
  const update = (data) => gql('mutation($id: UUID!, $data: ListingUpdateInput!) { updateListing(id:$id, data:$data) { id } }',
    { id: SAMPLE_LISTING, data });
  const questions = async () => (await gql(`{ listingQuestions(filter:{listingId:{eq:"${SAMPLE_LISTING}"}}) {
    edges { node { id question reviewState } } } }`)).listingQuestions.edges.map(({node}) => node);
  const sink = (value) => metadata(OURS,
    'mutation($v:String!, $a:UUID!) { updateOneApplicationVariable(key:"RELEASE_TEST_SINK", value:$v, applicationId:$a) }',
    { v: value, a: keyApp });
  const variables = (await metadata(OURS, `{ findOneApplication(id:"${keyApp}") { applicationVariables { key value } } }`)).findOneApplication.applicationVariables;
  assert.equal(!!variables.find((v) => v.key === 'RELEASE_TEST_SINK')?.value, false);
  const { propertyId, limitedReplies, askingPrice } = await listing();
  assert.equal(Number(askingPrice.amountMicros), 1800000000000);
  const before = await questions();
  const buyers = [], visits = [];
  try {
    await sink('recovery');
    await update({ limitedReplies: 'on:' + SAMPLE_LISTING + ':' + propertyId + ':' + randomUUID() });
    const receipt = await publishTest(context);
    const { version, id: conversationId } = receipt;
    const source = { campaignId, version };
    const event = { ...source, action: 'receive', simulated: true, event: 'message_created', conversation: { id: conversationId },
      id: 'price', account, post: receipt.id, content: 'بكام؟' };
    const command = (action, seat = 'owner', id = conversationId) => route(path, { ...source, action, conversationId: id }, seat);
    const absent = randomUUID(), late = randomUUID();
    for (const id of [conversationId, absent, late]) {
      const buyer = appUid(JSON.stringify(['marketing-buyer', campaignId, version, id]));
      buyers.push(buyer);
      visits.push(appUid('marketing-viewing.' + buyer));
    }
    const field = (key) => owner.getByTestId('inbox-' + key);
    const press = async (key, action) => {
      const button = field(key).and(owner.locator(':enabled'));
      await button.focus();
      await button.and(owner.locator(':focus')).waitFor();
      const response = owner.waitForResponse((r) => new URL(r.url()).pathname.endsWith(path) &&
        r.request().method() === 'POST' && r.request().postDataJSON()?.action === action);
      await owner.keyboard.press('Enter');
      const reply = await (await response).json();
      assert.ok(reply.ok, key + ': ' + reply.reason);
      console.log('    ', new Date().toISOString(), key, reply.threads.map((t) => t.status), 'held', reply.held);
      return reply;
    };
    const open = async () => {
      await owner.goto(record);
      await owner.getByTestId('release-open-' + campaignId).press('Enter');
      return press('open', 'list');
    };
    assert.equal((await open()).held, 0);
    await field('unlinked').press('Enter');
    await owner.getByRole('alert').filter({ hasText: 'مقدرناش نربط' }).waitFor();
    assert.deepEqual((await press('refresh', 'list')).threads, []);
    await press('price', 'receive');
    const answered = await press('price', 'receive');
    assert.equal(answered.threads.length, 1);
    const [first] = answered.threads;
    assert.equal(first.buyerId, buyers[0]);
    assert.equal(first.turns.length, 1);
    assert.equal(first.turns[0].reply, 'السعر المطلوب ١٬٨٠٠٬٠٠٠ جنيه.');
    await field('answer').filter({ hasText: first.turns[0].reply }).waitFor();
    assert.equal(await field('thread').evaluate((node) => getComputedStyle(node).direction), 'rtl');
    await shot(owner, 'enquiry-price');
    for (const [key, type, id, name] of [['buyer', 'person', first.buyerId, first.buyer], ['listing', 'listing', SAMPLE_LISTING, first.listing]]) {
      const popup = owner.context().waitForEvent('page');
      await field(key).press('Enter');
      const tab = await popup;
      try {
        await tab.waitForURL('**/object/' + type + '/' + id + '**');
        await tab.getByText(name, { exact: false }).first().waitFor();
        await shot(tab, 'enquiry-' + key);
      } finally {
        await tab.close();
      }
      assert.equal(owner.url().split('#')[0], record);
    }
    await press('terms', 'receive');
    const pending = await press('terms', 'receive');
    assert.equal(pending.threads[0].status, 'UNANSWERED');
    assert.equal(pending.threads[0].turns.length, 2);
    await field('private').waitFor();
    const waiters = (await questions()).flatMap((q) => JSON.parse(q.reviewState || '{}').waiters ?? []);
    assert.equal(waiters.filter((w) => w.person === first.buyerId).length, 1);
    await shot(owner, 'enquiry-private');
    assert.equal((await press('transfer', 'transfer')).threads[0].claimed, false);
    assert.equal((await command('book')).ok, false);
    assert.equal((await press('claim', 'claim')).threads[0].mine, true);
    assert.equal((await command('list', 'dad')).threads[0].mine, false);
    assert.equal((await command('book', 'dad')).ok, false);
    const booked = await press('book', 'book');
    assert.equal(booked.held, 0);
    assert.equal(booked.threads[0].status, 'BOOKED');
    assert.equal(booked.threads[0].viewingId, visits[0]);
    assert.equal((await press('held', 'held')).held, 1);
    assert.equal((await command('held')).held, 1);
    const saved = await open();
    assert.equal(saved.held, 1);
    const [thread] = saved.threads;
    assert.equal(thread.status, 'HELD');
    const { viewing } = await gql(`{ viewing(filter:{id:{eq:"${visits[0]}"}}) { buyerId listingId status } }`);
    assert.deepEqual(viewing, { buyerId: first.buyerId, listingId: SAMPLE_LISTING, status: 'DONE' });
    await field('count').waitFor();
    await field('open').press('Enter');
    await field('thread').waitFor({ state: 'hidden' });
    await field('count').filter({ hasText: /1$/ }).waitFor();
    await shot(owner, 'enquiry-held');
    for (const seat of ['agent', 'outsider']) {
      assert.equal((await command('list', seat)).reason, 'forbidden');
      assert.equal((await route(path, event, seat)).reason, 'forbidden');
    }
    const anon = await fetch(SERVER + '/s' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event) });
    assert.ok([401, 403].includes(anon.status));
    const other = await graphql(TEST, `{ people(filter:{id:{eq:"${first.buyerId}"}}) { totalCount } }`);
    assert.equal(other.people.totalCount, 0);
    assert.equal((await route(path, { ...event, post: receipt.postId }, 'owner')).reason, 'unresolved');
    await route(path, { ...event, conversation: { id: absent } }, 'owner');
    await command('transfer', 'dad', absent);
    await command('claim', 'owner', absent);
    await command('book', 'owner', absent);
    const missed = await command('no-show', 'owner', absent);
    assert.equal(missed.held, 1);
    assert.ok(missed.threads.some((t) => t.status === 'NO_SHOW'));
    if (afterAttendance) await afterAttendance({ ...context, receipt, thread });
    await update({ askingPrice: { ...askingPrice, amountMicros: 1900000000000 } });
    const changed = await route(path, { ...event, conversation: { id: late }, id: 'changed' }, 'owner');
    assert.ok(changed.ok);
    const later = changed.threads.find((t) => t.buyerId === buyers[2]).turns.at(-1);
    assert.equal(later.messageId, 'changed');
    assert.ok(!later.reply);
    assert.ok(!changed.threads.find((t) => t.buyerId === first.buyerId).turns.some((turn) => turn.reply));
    assert.equal(changed.held, 1);
    console.log('     One answer, one private waiter, verified owner and viewing, denied restricted seats, unresolved reservation, no-show and changed price.');
  } finally {
    await sink('');
    await update({ limitedReplies, askingPrice });
    for (const q of await questions()) {
      const prior = before.find((row) => row.id === q.id);
      if (!prior && [appUid('listing-question.' + SAMPLE_LISTING + '.بكام؟'), appUid('listing-question.' + SAMPLE_LISTING + '.terms')].includes(q.id)) {
        await gql(`mutation { destroyListingQuestions(filter:{id:{eq:"${q.id}"}}) { id } }`);
      }
      if (prior && prior.reviewState !== q.reviewState) {
        await gql('mutation($id:UUID!, $value:String) { updateListingQuestion(id:$id,data:{reviewState:$value}) { id } }',
          { id: q.id, value: prior.reviewState });
      }
    }
    const ids = (values) => `{id:{in:${JSON.stringify(values)}}}`;
    await gql(`mutation { deleteViewings(filter:${ids(visits)}) { id } }`);
    await gql(`mutation { deletePeople(filter:${ids(buyers)}) { id } }`);
    await removeEventsAbout([...buyers, ...visits]);
    const remaining = await gql(`{ viewings(filter:${ids(visits)}) { totalCount } people(filter:${ids(buyers)}) { totalCount } }`);
    assert.equal(remaining.viewings.totalCount + remaining.people.totalCount, 0);
    assert.deepEqual(await listing(), { propertyId, limitedReplies, askingPrice });
    assert.deepEqual((await questions()).sort((a,b) => a.id.localeCompare(b.id)), before.sort((a,b) => a.id.localeCompare(b.id)));
    console.log('     Removed inbox buyers and visits and restored listing.');
  }
}

export const postEnquirySteps = (env, afterAttendance) => mediaRevisionSteps(env,
  (context) => replay(env, context, afterAttendance)).map((step) => ({ ...step, name: 'post-enquiry' }));

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'post-enquiry', order: -1, steps: postEnquirySteps,
  scope: [
    { glob: `${src}/marketing/{enquiry*,inbox*,release*}.{ts,tsx}`, why: 'Page receipt and Vivia conversation' },
    { glob: `${src}/logic-functions/marketing-enquiries.logic-function.ts`, why: 'signed-in enquiry endpoint' },
    { glob: `${src}/front-components/{app-route,serialized-value}.ts`, why: 'campaign controls' },
    { glob: `${src}/marketing/{media-contract,media-revisions,render-cut}.ts`, why: 'verified source of the post' },
    { glob: `${src}/posts/{mp4-probe,specs}.ts`, why: 'approved export' },
  ],
};
