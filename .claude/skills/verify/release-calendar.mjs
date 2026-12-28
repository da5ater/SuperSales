import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { OURS, untilServer } from './api.mjs';
import { SAMPLE_LISTING } from './listing-media.mjs';
import { mediaRevisionSteps } from './media-revisions.mjs';

const copy = 'شقة وسط البلد بالقرب من المترو';
const path = '/marketing-releases';
const field = (parent, name) => parent.getByTestId(`release-${name}`);
const row = (page, id) => field(page, `row-${id}`);
const delivery = (calendar, id) => calendar.entries.find((e) => e.id === id);
const command = (calendar, id, action) => ({
  campaignId: calendar.campaignId, revision: calendar.revision, id, version: delivery(calendar, id).version, action,
});

const calendar = async ({ owner, partner, record, campaignId, keyApp, gql, route, metadata, shot, photo, SERVER }) => {
  const read = async (seat = 'owner') => {
    const result = await route(path, { action: 'list', campaignId }, seat);
    assert.ok(result.ok, result.reason);
    return result.calendars.find((c) => c.campaignId === campaignId);
  };
  const press = async (page, button, action) => {
    await button.and(page.locator(':enabled')).waitFor();
    await button.focus();
    await button.and(page.locator(':focus')).waitFor();
    const reply = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(path) &&
      r.request().method() === 'POST' && r.request().postDataJSON().action === action);
    const start = Date.now();
    await page.keyboard.press('Enter');
    const result = await (await reply).json();
    console.log(`     ${new Date().toISOString()} ${action} via keyboard → server response ${Date.now() - start}ms`);
    return result;
  };
  const click = async (page, button, action) => {
    const result = await press(page, button, action);
    assert.ok(result.ok, action + ' failed ' + result.reason);
    return result.calendars.find((c) => c.campaignId === campaignId);
  };
  const sink = (value) => metadata(OURS,
    'mutation($v: String!, $a: UUID!) { updateOneApplicationVariable(key: "RELEASE_TEST_SINK", value: $v, applicationId: $a) }',
    { v: value, a: keyApp });
  const listing = async () => (await gql(`{ listings(filter: { id: { eq: "${SAMPLE_LISTING}" } }) {
    edges { node { status askingPrice { amountMicros currencyCode } } } } }`)).listings.edges[0].node;
  const update = (data) => gql('mutation($id: UUID!, $data: ListingUpdateInput!) { updateListing(id: $id, data: $data) { id } }',
    { id: SAMPLE_LISTING, data });
  const before = await listing();
  assert.equal(before.status, 'AVAILABLE');
  const variables = (await metadata(OURS, `{ findOneApplication(id: "${keyApp}") { applicationVariables { key value } } }`)).findOneApplication.applicationVariables;
  const provider = variables.find((v) => v.key === 'RELEASE_TEST_SINK');
  assert.ok(provider && !provider.value, 'Use a disconnected disposable provider');
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const time = (hour) => tomorrow + 'T' + hour + ':30';
  const today = field(partner, 'today');
  const refresh = (page) => click(page, field(page === partner ? today : page, 'refresh'), 'list');
  const approve = (id) => click(partner, field(row(today, id), 'approve'), 'approve');
  const save = () => click(owner, field(owner, 'save'), 'save');
  const create = async (channel, account, format, hour) => {
    await field(owner, 'new').click();
    await field(owner, 'channel').selectOption(channel);
    if (channel !== 'TIKTOK') await field(owner, 'format').selectOption(format);
    await field(owner, 'account').fill(account);
    await field(owner, 'time').fill(time(hour));
    await field(owner, 'copy').fill(copy);
    const result = await save();
    const entry = result.entries.find((e) => e.account === account);
    assert.equal(entry.cairo, time(hour));
    assert.equal(entry.format, format);
    assert.equal(entry.channel, channel);
    assert.equal(entry.photoId, format === 'PHOTO' ? photo : null);
    const preview = field(row(owner, entry.id), 'preview');
    await preview.waitFor();
    if (format === 'PHOTO') await preview.evaluate((image) => image.decode());
    return entry.id;
  };
  const move = async (id, hour) => {
    await field(row(owner, id), 'edit').click();
    await field(owner, 'time').fill(time(hour));
    const result = await save();
    assert.equal(result.entries.find((e) => e.id === id).cairo, time(hour));
    return result;
  };
  const accepted = async () => (await gql(`{ marketingCampaigns(filter: { id: { eq: "${campaignId}" } }) {
    edges { node { releasePlan } } } }`)).marketingCampaigns.edges[0].node.releasePlan.acceptances
      .map(({ seal, ...receipt }) => receipt);
  const recover = async () => {
    await sink('recovery');
    const fb = await create('FACEBOOK_PAGE', 'test-page-268', 'REEL', 10);
    const ig = await create('INSTAGRAM', 'test-instagram-268', 'REEL', 11);
    const group = await create('FACEBOOK_GROUP', 'جروب وسط البلد', 'REEL', 12);
    const whatsapp = await create('WHATSAPP_STATUS', 'حالة وسط البلد', 'PHOTO', 13);
    const tiktok = await create('TIKTOK', 'test-tiktok-268', 'REEL', 14);
    await partner.locator('a[href^="/page/"]').filter({ hasText: 'اليوم' }).first().click();
    await field(partner, 'review').press('Enter');
    const act = (page, id, action) => click(page, field(row(page, id), action), action);
    for (const id of [fb, ig, group, whatsapp, tiktok]) {
      assert.equal(delivery(await approve(id), id).status, [fb, ig].includes(id) ? 'SCHEDULED' : 'MANUAL');
    }
    const simulate = command(await read(), fb, 'simulate');
    const competing = partner.waitForRequest((r) => new URL(r.url()).pathname.endsWith(path) &&
      r.method() === 'POST' && r.postDataJSON().action === 'simulate').then((request) => {
      assert.deepEqual(request.postDataJSON(), simulate);
      return route(path, simulate, 'owner');
    });
    console.log('    ', new Date().toISOString(), 'Simulating Facebook from both seats.');
    const race = await Promise.all([press(partner, field(row(today, fb), 'simulate'), 'simulate'), competing]);
    assert.deepEqual(race.map((result) => result.ok ? 'ok' : result.reason).sort(), ['conflict', 'ok']);
    console.log('    ', new Date().toISOString(), 'Facebook simulation returned one success and one conflict.');
    const lost = await refresh(partner);
    assert.equal(delivery(lost, fb).status, 'UNCERTAIN');
    const expired = await act(partner, ig, 'simulate');
    assert.equal(delivery(expired, ig).status, 'FAILED');
    assert.ok(expired.entries.every((e) => !e.receipt));
    const first = await accepted();
    assert.equal(first.length, 1);
    const [original] = first;
    assert.equal(original.version, delivery(lost, fb).version);
    assert.equal((await route(path, command(expired, fb, 'retry'), 'dad')).ok, false);
    for (const seat of ['agent', 'outsider']) {
      for (const [id, action] of [[fb, 'reconcile'], [ig, 'retry'], [group, 'confirm']]) {
        assert.equal((await route(path, command(expired, id, action), seat)).reason, 'forbidden');
      }
    }

    await owner.reload();
    const warning = (id) => field(owner, 'warning-' + id);
    await warning(fb).filter({ hasText: 'test-page-268' }).waitFor();
    await warning(ig).filter({ hasText: 'test-instagram-268' }).waitFor();
    await warning(group).waitFor();
    await shot(owner, 'release-recovery-alerts');
    await field(owner, 'open-' + campaignId).press('Enter');
    const uncertain = row(owner, fb);
    await field(uncertain, 'status').filter({ hasText: 'غير مؤكّد' }).waitFor();
    assert.equal(await uncertain.evaluate((el) => getComputedStyle(el).direction), 'rtl');
    assert.equal(await field(uncertain, 'retry').count(), 0);
    console.log('    ', new Date().toISOString(), 'Reconciling the Facebook receipt.');
    const reconciled = await act(owner, fb, 'reconcile');
    assert.deepEqual(delivery(reconciled, fb).receipt, original);
    await warning(fb).waitFor({ state: 'hidden' });
    await warning(ig).waitFor();
    const seen = await refresh(partner);
    await field(row(today, ig), 'status').filter({ hasText: 'صلاحية الاتصال' }).waitFor();
    await field(row(today, fb), 'receipt').filter({ hasText: original.id }).waitFor();
    await shot(partner, 'release-partial-success');
    const retried = await act(partner, ig, 'retry');
    assert.equal((await route(path, command(seen, ig, 'retry'), 'owner')).ok, false);
    const instagram = delivery(retried, ig).receipt;
    await field(row(today, ig), 'receipt').filter({ hasText: instagram.id }).waitFor();
    assert.equal(instagram.version, delivery(expired, ig).version);
    assert.notEqual(original.id, instagram.id);
    for (const receipt of [original, instagram]) {
      assert.equal(receipt.publisher, 'postiz-test');
      assert.equal(receipt.link, 'https://postiz.invalid/posts/' + receipt.id);
    }
    console.log('     Reconciled Facebook', original.id, 'and retried Instagram', instagram.id, 'in the local double.');

    for (const id of [group, whatsapp, tiktok]) {
      const task = delivery(retried, id);
      assert.equal(task.status, 'MANUAL');
      assert.ok(!task.receipt);
      const item = row(today, id);
      for (const text of [task.account, copy]) await item.filter({ hasText: text }).waitFor();
      const href = await field(item, 'export').getAttribute('href');
      assert.equal(new URL(href).origin, SERVER);
      const approved = id === whatsapp ? retried.photos.find((p) => p.id === photo).url : retried.reel;
      assert.ok(href === approved, task.channel + ' links to the wrong export');
      await field(item, 'confirm').waitFor();
    }
    await partner.bringToFront();
    await partner.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(partner.url()).origin });
    await field(row(today, group), 'copy-text').press('Enter');
    await partner.waitForFunction(async (text) => (await navigator.clipboard.readText()) === text, copy);
    const link = 'https://group.invalid/posts/268';
    const input = field(row(today, group), 'link');
    const disabled = field(row(today, group), 'confirm').and(partner.locator(':disabled'));
    await input.fill('http://group.invalid');
    await disabled.waitFor();
    await input.press('Escape');
    await disabled.waitFor({ state: 'hidden' });
    assert.equal(await input.inputValue(), '');
    await input.fill(link);
    const confirmed = await act(partner, group, 'confirm');
    const manual = delivery(confirmed, group).receipt;
    assert.equal(manual.publisher, 'manual');
    assert.equal(manual.link, link);
    assert.equal(manual.version, delivery(retried, group).version);
    await owner.reload();
    await field(owner, 'open-' + campaignId).press('Enter');
    const receipts = [original, instagram, manual];
    for (const [id, receipt] of [[fb, original], [ig, instagram], [group, manual]]) {
      const item = row(owner, id);
      assert.equal(receipt.account, delivery(confirmed, id).account);
      assert.equal(receipt.campaignId, campaignId);
      assert.equal(receipt.listingId, SAMPLE_LISTING);
      await field(item, 'receipt').filter({ hasText: receipt.id }).waitFor();
      assert.equal(await field(item, 'post-link').getAttribute('href'), receipt.link);
      assert.equal(await field(item, 'retry').count(), 0);
    }
    console.log('     Downtown receipts', JSON.stringify(receipts, [
      'id', 'postId', 'integrationId', 'publisher', 'version', 'campaignId', 'listingId', 'mediaRevision', 'cutId',
      'exportId', 'sha256', 'channel', 'account', 'acceptedAt', 'link',
    ]));
    const cancelled = await act(owner, tiktok, 'cancel');
    assert.equal(delivery(cancelled, tiktok).status, 'CANCELLED');
    await field(row(owner, tiktok), 'status').filter({ hasText: 'اتلغى' }).waitFor();
    await field(row(owner, whatsapp), 'confirm').waitFor();
    await shot(owner, 'release-receipts');
    console.log('     Group confirmed with link', link, 'WhatsApp still manual. TikTok cancelled.');
    await sink('');
    return { receipts, whatsapp, tiktok };
  };
  let edited = false;
  try {
    await owner.goto(record);
    await field(owner, 'open-' + campaignId).press('Enter');
    const recovered = await recover();
    const reel = await create('FACEBOOK_PAGE', 'test-page-267', 'REEL', 15);
    const manual = await create('MANUAL', 'نشرة الحي', 'PHOTO', 16);
    await move(manual, 17);
    assert.equal(await row(owner, reel).evaluate((el) => getComputedStyle(el).direction), 'rtl');
    await shot(owner, 'release-plan');
    await partner.reload();
    await field(partner, 'review').click();
    await today.waitFor();
    const entry = (c) => c.entries.find((e) => e.id === reel);
    assert.equal(entry(await approve(reel)).status, 'DISCONNECTED');
    const initial = await approve(manual);
    assert.equal(initial.entries.find((e) => e.id === manual).status, 'MANUAL');
    await refresh(owner);
    const moved = await move(reel, 18);
    assert.ok(['REVIEW', 'STALE'].includes(entry(moved).status));
    await refresh(partner);
    const seen = await approve(reel);
    assert.equal(entry(seen).status, 'DISCONNECTED');
    edited = true;
    await update({ askingPrice: { currencyCode: 'EGP', amountMicros: 1950000000000 } });
    const stale = command(seen, reel, 'approve');
    assert.equal((await route(path, stale, 'dad')).ok, false);
    assert.equal((await route(path, command(seen, recovered.whatsapp, 'confirm'), 'owner')).ok, false);
    for (const page of [owner, partner]) {
      const current = await refresh(page);
      assert.equal(entry(current).status, 'STALE');
      assert.notEqual(current.terms, seen.terms);
      const status = field(row(page, reel), 'status');
      await status.filter({ hasText: 'النسخة اتغيّرت' }).waitFor();
      console.log('     Changed price', current.terms, '→', await status.innerText());
      await shot(page, page === owner ? 'release-owner' : 'release-partner');
    }
    for (const seat of ['agent', 'outsider']) {
      for (const command of [stale, { action: 'list', campaignId }]) {
        assert.equal((await route(path, command, seat)).reason, 'forbidden');
      }
    }
    const anon = await fetch(SERVER + '/s' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(stale) });
    assert.ok([401, 403].includes(anon.status));
    await sink('pending');
    const corrected = await approve(reel);
    assert.equal(entry(corrected).status, 'SCHEDULED');
    await update({ status: 'WITHDRAWN' });
    const stopped = await refresh(partner);
    for (const id of [reel, manual, recovered.whatsapp]) {
      assert.equal(delivery(stopped, id).status, 'STOPPED');
    }
    assert.equal(delivery(stopped, recovered.tiktok).status, 'CANCELLED');
    assert.equal(stopped.entries.length, 7);
    const successes = stopped.entries.filter((e) => e.status === 'CONFIRMED');
    assert.deepEqual(successes.map((e) => e.receipt), recovered.receipts);
    assert.deepEqual(await accepted(), recovered.receipts.slice(0, 2));
    assert.equal(stopped.cancellations.length, 1);
    const pending = field(today, 'pending-' + stopped.cancellations[0].id);
    await pending.waitFor();
    await shot(partner, 'release-withdrawn');
    await owner.reload();
    const warning = field(field(owner, 'warnings'), 'pending-' + stopped.cancellations[0].id);
    await warning.waitFor();
    await shot(owner, 'release-campaign-warning');
    await sink('confirmed:' + randomUUID());
    assert.equal((await read('dad')).cancellations.length, 1);
    await sink('confirmed:' + stopped.cancellations[0].id);
    await untilServer('matching cancellation', async () => (await read()).cancellations.length, (count) => count === 0);
    await refresh(partner);
    await pending.waitFor({ state: 'hidden' });
    await click(owner, field(owner, 'warnings-refresh'), 'list');
    await warning.waitFor({ state: 'hidden' });
    console.log('     Manual photo and Reel moved. Both stopped. Only matching sink receipt cleared cancellation.');
  } finally {
    if (edited) await update(before);
    await sink('');
    assert.deepEqual(await listing(), before);
  }
};

const src = 'packages/twenty-apps/alameen/src';
export const releaseCalendarSteps = (env) => mediaRevisionSteps(env, calendar);
export const group = {
  name: 'release-calendar', order: 0, steps: releaseCalendarSteps,
  scope: [
    { glob: `${src}/marketing/{release*,inbox-panel,inbox-contract,media-contract,media-revisions,render-cut,contract}.{ts,tsx}`, why: 'release approval and media identity' },
    { glob: `${src}/front-components/{app-route,serialized-value}.ts`, why: 'calendar and Today input and requests' },
    { glob: `${src}/{posts/specs,posts/mp4-probe,media/shots}.ts`, why: 'media validation' },
    { glob: `${src}/logic-functions/marketing-releases.logic-function.ts`, why: 'release endpoint' },
    { glob: `${src}/objects/marketing-campaign.object.ts`, why: 'stored plan' },
  ],
};
