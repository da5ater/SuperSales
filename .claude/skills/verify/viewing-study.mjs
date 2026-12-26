import assert from 'node:assert/strict';

import { OURS, TEST, untilServer } from './api.mjs';

const expected = {
  free: { eligible: 2, exposed: 1, offered: 1, declined: 0, qualified: 1, booked: 1, attended: 0, noShows: 1, sales: 0, commission: 0, fees: 0, travel: 80, time: 25 },
  paid: { eligible: 2, exposed: 2, offered: 2, declined: 1, qualified: 2, booked: 1, attended: 1, noShows: 0, sales: 1, commission: 3200, fees: 1000, travel: 60, time: 40 },
};

export const readStudy = async (page, arabic = false) => {
  await page.getByTestId('study-open').press('Enter');
  const report = page.getByTestId('study-report');
  await report.waitFor();
  await page.getByTestId('study-warning').filter({ hasText: arabic ? 'غير حاسمة' : 'Inconclusive' }).waitFor();
  for (const [arm, metrics] of Object.entries(expected)) {
    for (const [metric, value] of Object.entries(metrics)) {
      const id = 'study-' + arm + '-' + metric;
      assert.equal((await report.getByTestId(id).innerText()).trim(), String(value), id);
    }
  }
  await report.scrollIntoViewIfNeeded();
  if (arabic) {
    assert.equal(await report.evaluate((node) => getComputedStyle(node).direction), 'rtl');
    const box = await report.boundingBox();
    assert.ok(box && box.x >= -1 && box.x + box.width <= 391);
    assert.ok(await report.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
  }
  return report;
};

export const compareViewingOffers = async ({
  page, shot, funnel, api, key, details, evidence, createBuyer, startCall, drafts,
}) => {
  const { variableId: variable, versionId, buyerId: buyer, dealId: deal, assignmentId, words, whatsapp } = evidence;
  const { graphql, untilSaved, route } = api;
  const gql = (query) => graphql(OURS, query);
  const study = (id) => page.getByTestId('study-' + id);
  const booking = async (id) => {
    const { createViewing } = await gql(`mutation { createViewing(data: { name: "Trial ${key}", status: BOOKED, buyerId: "${id}" }) { id } }`);
    const startsAt = new Date().toISOString();
    await gql(`mutation { updateViewing(id: "${createViewing.id}", data: { startsAt: "${startsAt}" }) { id } }`);
    return createViewing.id;
  };
  const anotherCall = async (first, spoken) => {
    const id = await createBuyer(first);
    await startCall(page, id);
    await page.getByTestId('script-option-' + variable).click();
    await page.getByTestId('call-outcome-SPOKE').click();
    if (spoken) await page.getByTestId('script-words').fill(words);
    else {
      await page.getByTestId('script-simulate').click();
      await page.getByTestId('script-whatsapp').fill(whatsapp);
    }
    const save = page.getByTestId('call-save');
    await save.click();
    await save.filter({ hasText: 'Call recorded' }).waitFor();
    const saved = await untilSaved('calls', `{ personId: { eq: "${id}" } }`, 'id channel outcome scriptEvidence', { channel: 'PHONE', outcome: 'SPOKE' });
    const stored = JSON.parse(saved.scriptEvidence);
    assert.equal(stored.versionId, versionId);
    assert.equal(stored.words, spoken ? words : '');
    assert.equal(stored.whatsapp, spoken ? '' : whatsapp);
    return { buyer: id, call: saved.id };
  };

  const attended = await booking(buyer);
  const absent = await anotherCall('ليلى', true);
  const missed = await booking(absent.buyer);
  const declined = await anotherCall('مروان', true);
  const unexposed = await anotherCall('أميرة', false);
  for (const [id, status] of [[attended, 'DONE'], [missed, 'NO_SHOW']]) {
    await gql(`mutation { updateViewing(id: "${id}", data: { status: ${status} }) { id } }`);
  }
  await gql(`mutation { updateDeal(id: "${deal}", data: { dealType: SALE, stage: CLOSED, agreedAt: "${new Date().toISOString()}" }) { id } }`);
  for (const [purpose, egp] of [['SELLER_COMMISSION', 3200], ['DEPOSIT', 400]]) {
    await gql(`mutation { createDealPayment(data: { name: "Trial ${key}", dealId: "${deal}", purpose: ${purpose},
      amount: { amountMicros: ${egp * 1e6}, currencyCode: "EGP" }, paidAt: "${new Date().toISOString()}" }) { id } }`);
  }
  const money = async () => Promise.all([OURS, TEST].map(async (workspace) => {
    const { dealPayments } = await graphql(workspace, `{
      dealPayments(filter: { purpose: { in: [BUYER_COMMISSION, SELLER_COMMISSION] } }) { totalCount sumAmountAmountMicros }
    }`);
    const { dealPayments: receipts, viewings } = await graphql(workspace, `{
      dealPayments(filter: { dealId: { eq: "${deal}" } }) { edges { node { id purpose amount { amountMicros currencyCode } } } }
      viewings(filter: { id: { in: ["${attended}", "${missed}"] } }) { edges { node { id status feePercent feeAgreedAt feeCallId viewingFee { amountMicros currencyCode } } } }
    }`);
    return { dealPayments, receipts, viewings };
  }));
  const before = await money();
  assert.equal(before[0].receipts.edges.length, 2);
  assert.equal(before[0].viewings.edges.length, 2);
  assert.equal(before[1].receipts.edges.length + before[1].viewings.edges.length, 0);

  const load = async () => {
    await page.getByTestId('script-open').press('Enter');
    await page.getByTestId('script-load-' + variable).click();
  };
  await page.goto(funnel);
  await load();
  await study('open').press('Enter');
  await study('report').waitFor();
  const source = await study('source').innerText();
  for (const value of [versionId, details.sourceChannel, details.startsOn, details.endsOn, 'Phone calls only']) assert.ok(source.includes(value));
  await study('call-' + unexposed.call).press('Enter');
  await study('travel').fill('33');
  await study('travel').clear();
  assert.equal(await study('travel').inputValue(), '');
  assert.equal(await study('offered').count(), 0);
  await study('travel').press('Escape');
  await study('save').waitFor({ state: 'hidden' });
  assert.equal(await study('record-' + unexposed.call).count(), 0);
  const rows = [
    { id: assignmentId, arm: 'paid', viewing: attended, collected: true, travel: 60, time: 40 },
    { id: absent.call, arm: 'free', viewing: missed, travel: 80, time: 25 },
    { id: declined.call, arm: 'paid', declined: true, travel: 0, time: 0 },
    { id: unexposed.call, arm: 'free', travel: 0, time: 0 },
  ];
  for (const row of rows) {
    const { id, arm, viewing, travel, time } = row;
    await study('call-' + id).click();
    await study(arm).press('Space');
    await study('eligible').click();
    if (viewing || row.declined) {
      await study('qualified').click();
      await study('offered').click();
    }
    if (row.collected) {
      await study('travel').fill('0');
      await study('time').fill('0');
      await page.locator('[data-testid="study-save"]:enabled').press('Enter');
      await study('complete-' + id).waitFor();
      await page.reload();
      await load();
      await study('open').press('Enter');
      await study('complete-' + id).press('Enter');
      assert.equal(await study('paid-eligible').innerText(), '1');
      assert.equal(await study('paid-booked').innerText(), '0');
      assert.equal(await study('free').count(), 0);
      assert.equal(await study('save').isDisabled(), true);
    }
    if (row.declined) await study('declined').click();
    if (viewing) await study('viewing-' + viewing).click();
    if (row.collected) await study('collected').click();
    await study('travel').fill(String(travel));
    await study('time').fill(String(time));
    await page.locator('[data-testid="study-save"]:enabled').press('Enter');
    await study('save').waitFor({ state: 'hidden' });
    await study('record-' + id).waitFor();
    if (row.collected) {
      assert.equal(await study('complete-' + id).count(), 0);
      assert.equal(await study('paid-eligible').innerText(), '1');
      assert.equal(await study('paid-booked').innerText(), '1');
    }
  }
  const [saved] = await untilServer('four recorded viewing assignments', drafts, ([draft]) => draft.study?.length === rows.length);
  for (const { id, arm, viewing } of rows) {
    const entry = saved.study.find((item) => item.callId === id);
    assert.equal(entry.arm, arm);
    assert.equal(entry.versionId, versionId);
    assert.equal(entry.viewingId, viewing ?? '');
  }
  await page.reload();
  await load();
  const report = await readStudy(page);
  const request = { action: 'study', key, revision: saved.revision, versionId };
  const result = await route('/scripts', request);
  assert.equal(result.ok, true);
  assert.deepEqual(result.study.totals, expected);
  assert.equal((await route('/scripts', { ...request, enrollment: saved.study[0] })).ok, false);
  assert.equal((await route('/scripts', request, 'agent')).ok, false);
  const text = await report.innerText();
  assert.ok(text.includes('selection bias'));
  assert.ok(text.includes('Real charges, purchase credits and refunds are disabled'));
  assert.ok((await study('record-' + assignmentId).innerText()).includes(deal));
  assert.ok((await study('record-' + declined.call).innerText()).includes('Declined before booking'));
  for (const secret of [words, whatsapp, details.script]) {
    assert.ok(!text.includes(secret));
    assert.ok(!JSON.stringify(result).includes(secret));
  }
  assert.deepEqual(await money(), before);
  await study('warning').scrollIntoViewIfNeeded();
  await shot(page, 'viewing-study');
  const refresh = async (status, count) => {
    await gql(`mutation { updateViewing(id: "${missed}", data: { status: ${status} }) { id } }`);
    await study('refresh').click();
    await study('free-noShows').filter({ hasText: String(count) }).waitFor();
  };
  await refresh('BOOKED', 0);
  await study('gaps').filter({ hasText: 'Pending 1' }).waitFor();
  await refresh('NO_SHOW', 1);
  console.log('     Fictional viewing comparison', JSON.stringify({
    route: new URL(funnel).pathname, variable, versionId, recordedAt: new Date().toISOString(),
    calls: rows.map(({ id }) => id), attended, missed, expected,
  }));
};
