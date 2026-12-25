import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, TEST, untilServer, workspaceApi } from './api.mjs';
import { familyFiles, transcript } from './family-files.mjs';

const dad = 'بابا';
const broker = 'سمسار خارجي';
const question = 'الشقة في الدور الكام؟';
const nodes = (result) => result.edges.map(({ node }) => node);

export const familySteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql, metadata, route, removeEventsAbout, untilSaved } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const seed = Date.now();
  const id = randomUUID();
  const name = `شقة العيلة تجربة ${seed}`;
  const other = `شقة تانية تجربة ${seed}`;
  const names = JSON.stringify([name, other]);
  const marks = JSON.stringify(['authorize', 'confirm', 'conflict'].map((action) => `family.${action}.${id}`));
  const taskFilter = `{ title: { like: "%${name}%" } }`;
  const media = [];
  const filesByMessage = new Map();
  const flats = [];
  let started = false;

  const createFlat = async (label) => {
    const { createProperty: property } = await gql(`mutation { createProperty(data: { name: "${label}", propertyType: APARTMENT, rooms: 3 }) { id } }`);
    const { createListing: listing } = await gql(`mutation { createListing(data: { name: "${label}", propertyId: "${property.id}",
      status: UNCONFIRMED, bottomPrice: { amountMicros: 1234567000000, currencyCode: "EGP" } }) { id } }`);
    flats.push({ listingId: listing.id, propertyId: property.id });
  };

  const conversation = { id: randomUUID() };
  const deliver = async (index, content = '', sender = dad) => {
    const file = filesByMessage.get(index);
    const result = await route('/family-intake', {
      action: 'receive', simulated: true, name, offerId: id, conversation, index,
      sender: { id: sender === dad ? 'dad' : 'broker', name: sender },
      created_at: new Date(seed - (60 - index) * 1000).toISOString(),
      content: file?.mimeType === 'audio/wav' ? transcript : content,
      listingIds: flats.map((flat) => flat.listingId),
      attachment: file && { base64: file.bytes.toString('base64'), label: file.label, mimeType: file.mimeType },
    });
    assert.deepEqual(result, { ok: true }, 'Chatwoot delivery ' + index + ' ' + result.reason);
  };

  const read = async () => {
    const result = await route('/family-intake', { action: 'read' });
    assert(result.ok, result.reason);
    const found = result.items.filter((item) => item.id === id);
    assert.equal(found.length, 1);
    return found[0];
  };
  const roles = async () => (await metadata(OURS, '{ getRoles { id workspaceMembers { id } } }')).getRoles
    .flatMap((role) => role.workspaceMembers.map((member) => [role.id, member.id])).sort();
  const outbound = async () => nodes((await gql(`{ decisionMarks(filter: { name: { eq: "family.authorize.${id}" } }) {
    edges { node { version } } } }`)).decisionMarks).map((mark) => JSON.parse(mark.version)).sort((a, b) => a.at.localeCompare(b.at));
  const files = async () => nodes((await gql(`{ medias(filter: { name: { eq: "${name}" } }) {
    edges { node { id kind visibility stage listingId propertyId checksum thumbnail { fileId } } } } }`)).medias);
  const checkFiles = async ({ listingId = null, propertyId = null } = {}) => {
    const rows = await files();
    assert.deepEqual(rows.map((file) => file.id).sort(), [...media].sort());
    for (const file of rows) {
      assert.equal(file.visibility, 'INTERNAL');
      assert.equal(file.stage, 'RAW');
      assert.equal(file.listingId, listingId);
      assert.equal(file.propertyId, propertyId);
    }
  };

  const cleanup = async () => {
    if (!started) return;
    const { listings, properties } = await gql(`{ listings(filter: { name: { in: ${names} } }) { edges { node { id } } }
      properties(filter: { name: { in: ${names} } }) { edges { node { id } } } }`);
    const listingIds = nodes(listings).map((listing) => listing.id);
    const ids = [id, ...media, ...listingIds, ...nodes(properties).map((property) => property.id)];
    if (listingIds.length) {
      const filter = `{ listingId: { in: ${JSON.stringify(listingIds)} } }`;
      const { deleteMatches } = await gql(`mutation { deleteMatches(filter: ${filter}) { id } }`);
      ids.push(...deleteMatches.map((match) => match.id));
    }
    await gql(`mutation { deleteDecisionMarks(filter: { name: { in: ${marks} } }) { id }
      deleteTasks(filter: ${taskFilter}) { id }
      destroyMedias(filter: { name: { eq: "${name}" } }) { id }
      deleteListings(filter: { name: { in: ${names} } }) { id }
      deleteProperties(filter: { name: { in: ${names} } }) { id } }`);
    await removeEventsAbout(ids);
    const remaining = await gql(`{
      properties(filter: { name: { in: ${names} } }) { totalCount }
      listings(filter: { name: { in: ${names} } }) { totalCount }
      medias(filter: { name: { eq: "${name}" } }) { totalCount }
      decisionMarks(filter: { name: { in: ${marks} } }) { totalCount }
      opsEvents(filter: { subjectId: { eq: "${id}" } }) { totalCount }
    }`);
    for (const [key, value] of Object.entries(remaining)) assert.equal(value.totalCount, 0, key);
    console.log('Removed family intake probes');
    started = false;
  };

  const checkPartner = async (page) => {
    const { dad: account } = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours;
    const context = await page.context().browser().newContext();
    try {
      const partner = await context.newPage();
      const errors = [];
      partner.on('pageerror', (error) => errors.push(error.message));
      partner.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await partner.goto(`${FRONT}/welcome?locale=en`);
      const email = partner.getByPlaceholder('Email');
      const viaEmail = partner.getByRole('button', { name: 'Continue with Email' });
      await email.or(viaEmail).first().waitFor();
      if (await viaEmail.isVisible()) await viaEmail.click();
      await email.fill(account.email);
      await partner.getByRole('button', { name: 'Continue', exact: true }).click();
      await partner.getByPlaceholder('Password').fill(account.password);
      await partner.getByRole('button', { name: 'Sign in' }).click();
      await partner.getByPlaceholder('Password').waitFor({ state: 'hidden' });
      await partner.getByText('اليوم', { exact: true }).first().click();
      const card = partner.getByTestId(`family-offer-${id}`);
      await card.getByTestId('family-open').press('Enter');
      await card.getByText('تأكيد العرض', { exact: true }).waitFor();
      assert.equal(await card.evaluate((node) => getComputedStyle(node).direction), 'rtl');
      await card.getByTestId('family-confirm').scrollIntoViewIfNeeded();
      await shot(partner, 'family-partner-rtl');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  };

  const run = async ({ page }) => {
    const before = await roles();
    assert(before.length);
    started = true;
    await createFlat(name);
    await createFlat(other);
    const [flat] = flats;
    const { listingId, propertyId } = flat;
    (await familyFiles(seed)).forEach((file, index) => filesByMessage.set(index, file));
    for (const index of [4, 2, 0, 6, 1, 4, 5, 3]) await deliver(index, index === 4 ? 'صورة الشباك' : '');
    media.push(...(await files()).map((file) => file.id));
    assert.equal(media.length, 7);
    const ready = await untilServer('six private thumbnails', files, (rows) =>
      rows.length === 7 && rows.every((row) => row.checksum) &&
      rows.filter((row) => row.kind === 'PHOTO' && row.thumbnail?.length === 1).length === 6, { seconds: 60 });
    assert.equal(new Set(ready.flatMap((row) => row.thumbnail?.map((thumb) => thumb.fileId) ?? [])).size, 6);

    const card = page.getByTestId(`family-offer-${id}`);
    const field = (key) => card.getByTestId(`family-${key}`);
    const open = async () => {
      await page.getByText('Today', { exact: true }).first().click();
      await page.waitForURL(/\/page\/[0-9a-f-]{36}/);
      await page.reload();
      await field('open').click();
    };
    const visible = (text) => card.getByText(text).first().waitFor({ state: 'visible' });
    const item = await read();
    assert.equal(item.evidence.length, 7);
    const partner = await route('/family-intake', { action: 'read' }, 'dad');
    assert(partner.ok && partner.items.some((offer) => offer.id === id));
    const eventCount = await gql(`{ opsEvents(filter: { subjectId: { eq: "${id}" } }) { totalCount } }`);
    assert.equal(eventCount.opsEvents.totalCount, 7);
    assert.deepEqual(await route('/family-intake', { action: 'read' }, 'outsider'), { ok: false, reason: 'access' });
    assert.equal(item.candidates.length, 2);
    assert.equal(item.question.recipient, dad);
    assert.equal(item.question.text, 'تقصد أنهي شقة؟');
    await open();
    await visible(item.question.text);
    await visible(name);
    await visible(other);
    await checkFiles();
    assert.equal(await field('confirm').count(), 0);
    assert.deepEqual(await outbound(), []);
    await shot(page, 'family-choose-flat');

    await field('authorize').click();
    const clarification = await untilServer('one listing clarification', outbound, (entries) => entries.length === 1);
    assert.equal(clarification[0].text, item.question.text);
    assert.equal(clarification[0].recipient, dad);
    assert.equal(clarification[0].transport, 'test');
    assert.deepEqual(clarification[0].listingIds, flats.map((flat) => flat.listingId));
    await checkFiles();
    await deliver(7, name);
    await open();
    await visible(question);
    await visible(name);
    await visible(dad);
    await visible(transcript);
    await visible('صورة الشباك');
    assert.equal(await field('price').inputValue(), '1500000');
    assert.equal(await field('area').inputValue(), '120');
    assert.equal(await field('floor').inputValue(), '');
    const audio = card.locator('audio');
    await audio.evaluate((element) => element.load());
    await untilServer('playable voice note', () => audio.evaluate((el) => el.duration), (duration) => duration > 0 && Number.isFinite(duration));
    await untilServer('six distinct loaded photos', () => card.locator('img').evaluateAll((images) =>
      images.filter((image) => image.naturalWidth > 0).map((image) => image.currentSrc)), (urls) => urls.length === 6 && new Set(urls).size === 6);
    await checkFiles();
    assert.deepEqual(await outbound(), clarification);
    await field('authorize').scrollIntoViewIfNeeded();
    await shot(page, 'family-floor-preview');
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByText('Today', { exact: true }).first().click();
    await field('open').waitFor({ state: 'visible' });
    if (!await field('authorize').isVisible()) await field('open').click();
    await field('authorize').scrollIntoViewIfNeeded();
    assert(await card.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
    await shot(page, 'family-mobile');
    await page.setViewportSize(viewport);
    await open();
    await visible(question);
    await field('authorize').click();
    const log = await untilServer('one additional floor request', outbound, (entries) => entries.length === 2);
    assert.deepEqual(log.filter((entry) => entry.text !== question), clarification);
    const { at, writeId, ...request } = log.find((entry) => entry.text === question);
    assert(Date.parse(at) && writeId);
    assert.deepEqual(request, { recipient: dad, text: question, listingIds: [listingId], transport: 'test' });

    await deliver(8, 'الدور التالت');
    await deliver(8, 'الدور التالت');
    await open();
    assert.equal(await field('floor').inputValue(), '3');
    const reply = await read();
    assert.equal(reply.evidence.filter((message) => message.text === 'الدور التالت').length, 1);
    assert.equal(reply.question, null);
    const floor = async () => (await gql(`{ property(filter: { id: { eq: "${propertyId}" } }) { floor } }`)).property.floor;
    assert.equal(await floor(), null);
    await card.getByText('Confirm offer', { exact: true }).waitFor();
    await checkPartner(page);
    assert.equal(await card.evaluate((node) => getComputedStyle(node).direction), 'ltr');
    await field('area').fill('');
    await untilServer('disabled incomplete offer', () => field('confirm').isDisabled(), Boolean);
    await field('area').press('Escape');
    await untilServer('restored original area', () => field('area').inputValue(), '120');
    await field('area').fill('١٢١');
    await field('area').press('Tab');
    assert(await field('floor').evaluate((input) => input.matches(':focus')));
    await shot(page, 'family-confirm');
    await field('confirm').click();
    await untilSaved('properties', propertyId, 'floor sizeM2', { floor: 3, sizeM2: 121 });
    await untilServer('manual confirmation', read, { confirmed: true });
    await checkFiles(flat);

    const review = async (action, status, expected) => {
      await field(action).click();
      await untilServer(action, read, { conflict: { status } });
      assert.equal(await floor(), expected);
    };
    await deliver(9, 'الدور الخامس', broker);
    await open();
    for (const text of [dad, broker, 'الدور التالت', 'الدور الخامس']) await visible(text);
    const pending = await read();
    await visible(/[0-9٠-٩]+:[0-9٠-٩]{2}:[0-9٠-٩]{2}/);
    await visible(/^Broker floor\s*5$/);
    await visible(/^Current\s*3$/);
    await card.getByText('Pending', { exact: true }).waitFor();
    assert.equal(pending.conflict.floor, 5);
    assert.equal(pending.conflict.status, 'pending');
    assert.equal(await floor(), 3);
    await shot(page, 'family-broker-conflict');
    await review('defer', 'deferred', 3);
    await open();
    await review('reject', 'rejected', 3);
    await deliver(10, 'الدور السابع', broker);
    await open();
    await visible('الدور السابع');
    assert.equal(await floor(), 3);
    await review('accept', 'accepted', 7);

    await page.goto(`${FRONT}/object/listing/${listingId}`);
    await page.reload();
    await page.getByText(name, { exact: true }).first().waitFor();
    await shot(page, 'family-listing-reopened');
    const records = await gql(`{
      properties(filter: { name: { eq: "${name}" } }) { edges { node { id floor sizeM2 } } }
      listings(filter: { propertyId: { eq: "${propertyId}" } }) { edges { node { id askingPrice { amountMicros } } } }
      tasks(filter: ${taskFilter}) { totalCount }
      taskTargets(filter: { targetListingId: { eq: "${listingId}" } }) { totalCount }
      medias(filter: { listingId: { eq: "${listingId}" } }) { totalCount }
      posts(filter: { listingId: { eq: "${listingId}" } }) { totalCount }
      mediaSends(filter: { mediaId: { in: ${JSON.stringify(media)} } }) { totalCount }
    }`);
    assert.deepEqual(nodes(records.properties), [{ id: propertyId, floor: 7, sizeM2: 121 }]);
    const listings = nodes(records.listings);
    assert.deepEqual(listings.map((listing) => listing.id), [listingId]);
    assert.equal(Number(listings[0].askingPrice.amountMicros), 1500000000000);
    assert.equal(records.tasks.totalCount, 0);
    assert.equal(records.taskTargets.totalCount, 0);
    assert.equal(records.medias.totalCount, 7);
    assert.equal(records.posts.totalCount, 0);
    assert.equal(records.mediaSends.totalCount, 0);
    await checkFiles(flat);
    const saved = await read();
    for (const text of [transcript, 'الدور التالت', 'الدور الخامس', 'الدور السابع']) {
      assert.equal(saved.evidence.filter((message) => message.text === text && Date.parse(message.at)).length, 1);
    }
    assert.deepEqual(await route('/family-intake', { action: 'read' }, 'outsider'), { ok: false, reason: 'access' });
    const isolated = await graphql(TEST, `{ opsEvents(filter: { subjectId: { eq: "${id}" } }) { totalCount } }`);
    assert.equal(isolated.opsEvents.totalCount, 0);
    assert.deepEqual(await roles(), before);
    assert.deepEqual(await outbound(), log);
    console.log(JSON.stringify({ conversation: conversation.id, offer: id, log, records }));
    await cleanup();
  };
  const steps = [{ name: 'family-intake', run }];
  steps.cleanup = cleanup;
  return steps;
};

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'family-intake', order: 230, steps: familySteps,
  scope: [
    { glob: '.claude/skills/verify/family-files.mjs', why: 'offline evidence' },
    { glob: `${src}/front-components/{app-route,serialized-value,use-office-language}.ts`, why: 'authorized calls and manual inputs' },
    { glob: `${src}/vivia/update-guards.ts`, why: 'review revisions' },
    { glob: `${src}/{groups/rules,groups/sort,jobs/phone,jobs/market,fields/property-types,fields/type-facts,objects/property.object}.ts`, why: 'Arabic facts and flat type' },
    { glob: `${src}/realtor-line/{facts,ask}.ts`, why: 'voice and reply parsing' },
    { glob: `${src}/family-intake/**`, why: 'conversation and review state' },
    { glob: `${src}/logic-functions/family-intake.logic-function.ts`, why: 'the family intake route' },
    { glob: `${src}/front-components/family-intake.tsx`, why: 'the review card' },
  ],
};
