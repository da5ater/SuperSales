import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { OURS, untilServer } from './api.mjs';
import { SAMPLE_LISTING } from './listing-media.mjs';
import { mediaRevisionSteps } from './media-revisions.mjs';

const path = '/marketing-releases';
const field = (parent, name) => parent.getByTestId(`release-${name}`);
const row = (page, id) => field(page, `row-${id}`);

const calendar = async ({ owner, partner, record, campaignId, keyApp, gql, route, metadata, shot, photo, SERVER }) => {
  const read = async (seat = 'owner') => {
    const result = await route(path, { action: 'list', campaignId }, seat);
    assert.ok(result.ok, result.reason);
    return result.calendars.find((c) => c.campaignId === campaignId);
  };
  const click = async (page, button, action) => {
    const reply = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(path) &&
      r.request().method() === 'POST' && r.request().postDataJSON().action === action);
    await button.press('Enter');
    const result = await (await reply).json();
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
    await field(owner, 'format').selectOption(format);
    await field(owner, 'account').fill(account);
    await field(owner, 'time').fill(time(hour));
    await field(owner, 'copy').fill('شقة وسط البلد بالقرب من المترو');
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
  let edited = false;
  try {
    await owner.goto(record);
    await field(owner, 'open-' + campaignId).press('Enter');
    const reel = await create('FACEBOOK_PAGE', 'test-page-267', 'REEL', 15);
    const manual = await create('MANUAL', 'نشرة الحي', 'PHOTO', 16);
    await move(manual, 17);
    assert.equal(await row(owner, reel).evaluate((el) => getComputedStyle(el).direction), 'rtl');
    await shot(owner, 'release-plan');
    await partner.locator('a[href^="/page/"]').filter({ hasText: 'اليوم' }).first().click();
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
    const stale = { action: 'approve', id: reel, campaignId, revision: seen.revision, version: entry(seen).version };
    assert.equal((await route(path, stale, 'dad')).ok, false);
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
    assert.ok(stopped.entries.length === 2 && stopped.entries.every((e) => e.status === 'STOPPED'));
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
    { glob: `${src}/marketing/{release*,media-contract,media-revisions,render-cut,contract}.{ts,tsx}`, why: 'release approval and media identity' },
    { glob: `${src}/front-components/{app-route,serialized-value}.ts`, why: 'calendar and Today input and requests' },
    { glob: `${src}/{posts/specs,posts/mp4-probe,media/shots}.ts`, why: 'media validation' },
    { glob: `${src}/logic-functions/marketing-releases.logic-function.ts`, why: 'release endpoint' },
    { glob: `${src}/objects/marketing-campaign.object.ts`, why: 'stored plan' },
  ],
};
