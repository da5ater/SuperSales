// Steps for the القرارات queue on اليوم (features/decisions.md): three probe decisions, one of each CRM type,
// ranked as src/decisions/rank.ts says, then approved, skipped, snoozed and edited from the page. Every step
// makes its own probes (names carry the run's stamp) and removes them; a state is proved by the server's answer
// after a reload (GraphQL, and the queue route), never by what the row showed.
import { OURS, workspaceApi } from './api.mjs';
import { bookingKey, brokerKey, toBookKey, callKey, decisionRow, expectDecision, expectNoDecision, followUpKey, leadKey, matchKey, notReadyKey, openToday } from './today.mjs';

// Runs inside the row. A lead task key and the person it opens have different identities.
export function checkTaskActions(row, { key, personId, approve, reminder, english }) {
  const groups = row.querySelectorAll('[data-testid="task-actions"]');
  if (groups.length !== 1) throw new Error(`${key} has ${groups.length} action groups`);
  const expected = [
    [english ? 'Edit' : 'تعديل', 'decision-edit-' + key], [english ? 'Skip' : 'تخطي'], [english ? 'Snooze' : 'أجّل'],
  ];
  if (personId) expected.push([english ? 'Call details' : 'ملف المكالمة', 'decision-call-' + personId]);
  if (approve) expected.push([approve]);
  if (reminder) expected.push([english ? 'Incorrect reminder · Do not log a call' : 'التذكير ده غلط · من غير تسجيل مكالمة']);
  const buttons = Array.from(groups[0].querySelectorAll('button'));
  const labels = buttons.map((button) => button.textContent.trim());
  for (const [label, id] of expected) {
    const button = buttons[labels.indexOf(label)];
    if (!button || button.disabled || (id && button.dataset.testid !== id)) {
      throw new Error(`${key} expected enabled ${label} ${id ?? ''}, found ${button?.outerHTML ?? labels.join(', ')}`);
    }
  }
  if (buttons.length !== expected.length) throw new Error(`${key} unexpected actions: ${labels.join(', ')}`);
  return labels;
}

const expectTaskActions = async (row, key, options = {}) => {
  const labels = await row.evaluate(checkTaskActions, { key, ...options, english: true });
  const actions = row.getByTestId('task-actions');
  for (const name of labels) await actions.getByRole('button', { name, exact: true }).waitFor({ state: 'visible' });
};

const DAY = 86_400_000;
const HOUR = 3_600_000;
const BASE_URGENCY = { call: 2, match: 1.5, followUp: 2, notReady: 1, broker: 1 };
// The ranking formula of src/decisions/rank.ts, written out again so a change to one shows as a failure here.
const weight = (amount) => 1 + Math.log10(1 + amount / 100_000);
const score = ({ amount, base, dueAt }, now) => weight(amount) * base * (1 + Math.min(Math.max(0, now - Date.parse(dueAt)) / DAY, 14) / 7);
const egp = (amount) => `{ amountMicros: ${amount * 1e6}, currencyCode: "EGP" }`;

// Board and list reuse keys. Read every row in one layout pass and reject a
// frame if any target was replaced, hidden, duplicated or moved.
export const stableRankedHeights = async (keys) => {
  const lists = document.querySelectorAll('[data-testid="today-list"]');
  if (lists.length !== 1) return false;
  const list = lists[0];
  const measure = () => keys.map((key) => {
    const matches = list.querySelectorAll(`[data-testid="decision-${key}"]`);
    if (matches.length !== 1) return null;
    const row = matches[0];
    const { width, height, y } = row.getBoundingClientRect();
    return width && height && getComputedStyle(row).visibility === 'visible' ? { row, y } : null;
  });
  const first = measure();
  await new Promise(requestAnimationFrame);
  const next = measure();
  if (!list.isConnected || !list.matches('[data-testid="today-list"]') ||
      next.some((item, i) => !item || item.row !== first[i]?.row || item.y !== first[i].y)) return false;
  return next.map((item) => item.y);
};

export const decisionsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, route, removeEventsAbout, queueKeys } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  // Everything the steps made, so cleanup finds it even when a step failed halfway.
  const made = { tasks: [], listings: [], people: [], matches: [], viewings: [], keys: [] };
  let n = 0;

  // One call, one match and one follow-up, each about a different amount and overdue by a different time:
  //   call      listing 4,000,000, due 2 days ago  -> 2   x 1 + 2/7 x weight(4M)  = 6.72
  //   match     listing 1,000,000, made 3 days ago -> 1.5 x 1 + 3/7 x weight(1M)  = 4.38
  //   followUp  seller wants 2,000,000, due 5 days ago -> 2 x 1 + 5/7 x weight(2M) = 7.96
  //   notReady  Vivia: the match's listing is not ready, 1,000,000, no due date -> 1 x weight(1M) = 2.04
  //   broker    a person rated HIGH, nobody decided, no money, no due date -> 1 x 1 = 1.00
  // so the order (follow-up, call, match, notReady, broker) is neither the order of the money nor of the types. The
  // not-ready listing is the second module (vivia) in the same list.
  const makeProbes = async () => {
    const tag = `${run}-${++n}`;
    const at = (days) => new Date(Date.now() - days * DAY).toISOString();
    const listing = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(`عرض قرار تجربة ${tag}`)}, dealType: SALE, status: UNCONFIRMED,
      lastConfirmedAt: "${at(31)}", askingPrice: ${egp(4_000_000)} }) { id } }`)).createListing.id;
    const matchListing = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(`عرض مطابقة قرار تجربة ${tag}`)}, dealType: SALE, status: AVAILABLE,
      askingPrice: ${egp(1_000_000)} }) { id } }`)).createListing.id;
    const task = (await gql(`mutation { createTask(data: { title: ${JSON.stringify(`اتصل بالمالك وأكد العرض: عرض قرار تجربة ${tag}`)}, taskKind: OWNER_CALL,
      status: TODO, dueAt: "${at(2)}" }) { id } }`)).createTask.id;
    await gql(`mutation { createTaskTarget(data: { taskId: "${task}", targetListingId: "${listing}" }) { id } }`);
    const seller = (await gql(`mutation { createPerson(data: { name: { firstName: "بايع", lastName: ${JSON.stringify(`قرار تجربة ${tag}`)} },
      sellerStage: CALL, priceWanted: ${egp(2_000_000)}, followUpAt: "${at(5)}" }) { id } }`)).createPerson.id;
    const buyer = (await gql(`mutation { createPerson(data: { name: { firstName: "مشتري", lastName: ${JSON.stringify(`قرار تجربة ${tag}`)} } }) { id } }`)).createPerson.id;
    const match = (await gql(`mutation { createMatch(data: { name: ${JSON.stringify(`مشتري قرار تجربة ${tag} ← عرض مطابقة قرار تجربة ${tag}`)}, buyerId: "${buyer}",
      listingId: "${matchListing}", fit: EXACT, status: NEW, createdAt: "${at(3)}" }) { id } }`)).createMatch.id;
    // brokerLikelihood is a job's field but not read-only: set it directly (broker-recent would recompute it from
    // sightings, and this person has none, so the steps must finish before its next five-minute run).
    const broker = (await gql(`mutation { createPerson(data: { name: { firstName: "سمسار", lastName: ${JSON.stringify(`قرار تجربة ${tag}`)} },
      brokerLikelihood: HIGH, propertiesSeen: 3, groupsSeen: 2 }) { id } }`)).createPerson.id;
    made.people.push(broker);
    made.listings.push(listing, matchListing);
    made.tasks.push(task);
    made.people.push(seller, buyer);
    made.matches.push(match);
    const keys = { call: callKey(task), match: matchKey(match), followUp: followUpKey(seller), broker: brokerKey(broker) };
    // The match's listing has no property, photos or papers, so Vivia's checklist lists it as not ready.
    const notReady = notReadyKey(matchListing);
    made.keys.push(...Object.values(keys), notReady);
    return { tag, listing, matchListing, task, seller, buyer, broker, match, keys, notReady };
  };

  const removeProbes = async () => {
    const remove = async (plural, ids) => {
      if (ids.length) await gql(`mutation { delete${plural}(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
    };
    await remove('Matches', made.matches);
    await remove('Tasks', made.tasks);
    await remove('Viewings', made.viewings);
    // The Calls that اتابعت and كلمته logged for the probe people.
    if (made.people.length) await gql(`mutation { deleteCalls(filter: { personId: { in: ${JSON.stringify(made.people)} } }) { id } }`);
    await remove('People', made.people);
    await remove('Listings', made.listings);
    if (made.keys.length) await gql(`mutation { deleteDecisionMarks(filter: { name: { in: ${JSON.stringify(made.keys)} } }) { id } }`);
    // The probes' created events (B17) leave الأحداث with them.
    await removeEventsAbout([...made.listings, ...made.people, ...made.matches, ...made.viewings]);
  };

  // The queue as the server answers it now (all of it, not the top 50), restricted to the probes' keys, in order.
  const probeQueue = async (keys) => {
    const { items } = await route('/decisions', { limit: 100_000 });
    return items.filter((item) => keys.includes(item.key));
  };
  const markOf = async (key) =>
    (await gql(`{ decisionMarks(filter: { name: { eq: ${JSON.stringify(key)} } }) { edges { node { id action until version } } } }`)).decisionMarks.edges.map((e) => e.node);
  const callsOf = async (personId) =>
    (await gql(`{ calls(filter: { personId: { eq: "${personId}" } }) { edges { node { id name outcome calledAt } } } }`)).calls.edges.map((e) => e.node);
  const rowButton = (page, key, name) => decisionRow(page, key).getByTestId('task-actions').getByRole('button', { name, exact: true });
  const goneFromServer = async (keys, what) => {
    const left = await probeQueue(keys);
    if (left.length) throw new Error(`${what}: the queue route still has ${left.map((i) => i.key).join(', ')}`);
  };

  const steps = [
    {
      // The three decisions are in one list, in the order the formula gives, on the server and on the page.
      name: 'decisions-ranking',
      async run({ page }) {
        const probes = await makeProbes();
        const { keys } = probes;
        const now = Date.now();
        const dueOf = async () => ({
          call: (await gql(`{ task(filter: { id: { eq: "${probes.task}" } }) { dueAt } }`)).task.dueAt,
          match: (await gql(`{ match(filter: { id: { eq: "${probes.match}" } }) { createdAt } }`)).match.createdAt,
          followUp: (await gql(`{ person(filter: { id: { eq: "${probes.seller}" } }) { followUpAt } }`)).person.followUpAt,
        });
        const due = await dueOf();
        const wanted = [
          ['followUp', { amount: 2_000_000, base: BASE_URGENCY.followUp, dueAt: due.followUp }],
          ['call', { amount: 4_000_000, base: BASE_URGENCY.call, dueAt: due.call }],
          ['match', { amount: 1_000_000, base: BASE_URGENCY.match, dueAt: due.match }],
        ].map(([kind, input]) => ({ kind, key: keys[kind], score: score(input, now) }));
        wanted.push({ kind: 'notReady', key: probes.notReady, score: score({ amount: 1_000_000, base: BASE_URGENCY.notReady, dueAt: new Date(now).toISOString() }, now) });
        wanted.push({ kind: 'broker', key: keys.broker, score: score({ amount: 0, base: BASE_URGENCY.broker, dueAt: new Date(now).toISOString() }, now) });
        const expectedOrder = [...wanted].sort((a, b) => b.score - a.score).map((w) => w.key);
        if (JSON.stringify(expectedOrder) !== JSON.stringify([keys.followUp, keys.call, keys.match, probes.notReady, keys.broker])) {
          throw new Error(`the probes do not rank as designed: ${JSON.stringify(wanted)}`);
        }

        const served = await probeQueue([...Object.values(keys), probes.notReady]);
        if (JSON.stringify(served.map((i) => i.key)) !== JSON.stringify(expectedOrder)) {
          throw new Error(`the queue route orders the probes ${served.map((i) => i.key).join(', ')}, the formula says ${expectedOrder.join(', ')}`);
        }
        for (const item of served) {
          const want = wanted.find((w) => w.key === item.key).score;
          if (Math.abs(item.score - want) / want > 0.02) throw new Error(`${item.key} scores ${item.score}, the formula says ${want.toFixed(3)}`);
        }
        const modules = [...new Set(served.map((i) => i.module))].sort();
        const types = served.map((i) => i.type).sort();
        if (JSON.stringify(modules) !== JSON.stringify(['crm', 'vivia']) || JSON.stringify(types) !== JSON.stringify(['broker.suspected', 'call.due', 'followUp.due', 'listing.notReady', 'match.new'])) {
          throw new Error(`expected one of each type from crm and vivia, got ${JSON.stringify(served.map((i) => [i.module, i.type]))}`);
        }
        const vivia = served.find((i) => i.module === 'vivia');
        if (vivia.approveLabel !== null || !vivia.detail) throw new Error(`the vivia item reads ${JSON.stringify(vivia)}, expected no approve label and a detail (the missing items, or not yet checked)`);
        console.log(`     route order: ${served.map((i) => `${i.type} ${i.score.toFixed(2)}`).join(' > ')}`);

        await openToday(page);
        const board = page.getByTestId('today-board');
        await board.waitFor({ state: 'visible' });
        for (const key of expectedOrder) {
          await decisionRow(board, key).waitFor({ state: 'visible', timeout: 15000 });
          if (await decisionRow(page, key).count() !== 1) throw new Error('board missing or duplicating ' + key);
        }
        await page.getByTestId('today-ranked').click();
        const list = page.getByTestId('today-list');
        await list.waitFor({ state: 'visible' });
        await board.waitFor({ state: 'detached' });
        for (const key of expectedOrder) {
          await decisionRow(list, key).waitFor({ state: 'visible', timeout: 15000 });
          if (await decisionRow(page, key).count() !== 1) throw new Error('ranked list missing or duplicating ' + key);
        }
        const snapshot = await page.waitForFunction(stableRankedHeights, expectedOrder, { timeout: 15000 });
        const ys = await snapshot.jsonValue();
        await snapshot.dispose();
        if (!(ys[0] < ys[1] && ys[1] < ys[2] && ys[2] < ys[3] && ys[3] < ys[4])) throw new Error(`the page lists the probes at heights ${ys.join(', ')}, expected the formula's order top to bottom`);
        for (const [key, chip, label] of [[keys.followUp, 'Follow-up', 'Followed up'], [keys.call, 'Call the owner', 'Owner confirmed'], [keys.match, 'New match', 'Shown to client'], [probes.notReady, 'Listing not ready for Vivia', null], [keys.broker, 'Possible broker', 'Confirm broker']]) {
          const row = decisionRow(list, key);
          if (!(await row.getByText(chip, { exact: true }).count())) throw new Error(`${key} has no ${chip} chip`);
          const personId = key === keys.followUp ? probes.seller : key === keys.broker ? probes.broker : undefined;
          await expectTaskActions(row, key, { personId, approve: label, reminder: key === keys.followUp });
        }
        // The extra action opens a checklist. Only a successful readiness check can close this decision.
        const review = decisionRow(list, probes.notReady).getByRole('button', { name: /Review missing details/ })
          .and(list.getByTestId('decision-repair-' + probes.matchListing));
        await review.waitFor({ state: 'visible' });
        if ((await decisionRow(list, probes.notReady).getByRole('button').and(page.locator('button:not([data-testid^="today-run-"])')).count()) !== 4) throw new Error('expected review, edit, skip and snooze only');
        await review.click();
        const panel = decisionRow(list, probes.notReady);
        await panel.getByRole('button', { name: 'Check again' }).click();
        await panel.getByText('○ Missing property', { exact: true }).waitFor({ state: 'visible' });
        if (await panel.getByTestId('repair-floor').count()) throw new Error('cannot repair an unlinked property');
        await panel.getByRole('button', { name: 'Close review' }).click();
        await shot(page, 'decisions-ranking');
      },
    },
    {
      // Approve writes what the type says, and the row is gone from the server's answer after a reload.
      name: 'decisions-approve',
      async run({ page }) {
        const probes = await makeProbes();
        const { keys } = probes;
        await openToday(page);
        for (const [key, label] of [[keys.followUp, 'Followed up'], [keys.call, 'Owner confirmed'], [keys.match, 'Shown to client'], [keys.broker, 'Confirm broker']]) {
          await expectDecision(page, key, `${key} in القرارات`);
          await rowButton(page, key, label).click();
          await decisionRow(page, key).waitFor({ state: 'detached', timeout: 15000 });
        }
        const task = (await gql(`{ task(filter: { id: { eq: "${probes.task}" } }) { status } }`)).task;
        if (task.status !== 'DONE') throw new Error(`the call task is ${task.status} after المالك أكد, expected DONE`);
        const listing = (await gql(`{ listing(filter: { id: { eq: "${probes.listing}" } }) { status lastConfirmedAt } }`)).listing;
        if (listing.status !== 'AVAILABLE' || Math.abs(Date.now() - Date.parse(listing.lastConfirmedAt)) > 10 * 60_000) {
          throw new Error(`the listing reads ${JSON.stringify(listing)} after المالك أكد, expected AVAILABLE and confirmed just now`);
        }
        const match = (await gql(`{ match(filter: { id: { eq: "${probes.match}" } }) { status } }`)).match;
        if (match.status !== 'OFFERED') throw new Error(`the match is ${match.status} after اتعرضت عليه, expected OFFERED`);
        const person = (await gql(`{ person(filter: { id: { eq: "${probes.seller}" } }) { followUpAt } }`)).person;
        if (person.followUpAt !== null) throw new Error(`the follow-up date is ${person.followUpAt} after اتابعت, expected none`);
        // اتابعت logs the contact, so the lead's reminder chain counts from it.
        const logged = await callsOf(probes.seller);
        if (logged.length !== 1 || logged[0].name !== 'متابعة من اليوم') throw new Error(`اتابعت logged ${JSON.stringify(logged)}, expected one متابعة من اليوم call`);
        const broker = (await gql(`{ person(filter: { id: { eq: "${probes.broker}" } }) { brokerStatus } }`)).person;
        if (broker.brokerStatus !== 'BROKER') throw new Error(`the person's brokerStatus is ${broker.brokerStatus} after أيوه سمسار, expected BROKER`);
        await goneFromServer(Object.values(keys), 'after approving all four');
        await openToday(page);
        for (const key of Object.values(keys)) await expectNoDecision(page, key, 'an approved decision', queueKeys);
        // Approving again says it is already settled, and writes nothing.
        const noApprove = await route('/decisions/act', { key: probes.notReady, action: 'approve', version: 'x' });
        if (noApprove.ok !== false) throw new Error(`approving a type with no approve answered ${JSON.stringify(noApprove)}`);
        const again = await route('/decisions/act', { key: keys.call, action: 'approve', version: 'x' });
        if (again.ok !== false || !again.reason) throw new Error(`a second approve answered ${JSON.stringify(again)}`);
        const unknown = await route('/decisions/act', { key: 'crm.nothing.here', action: 'approve', version: 'x' });
        if (unknown.ok !== false) throw new Error(`an unknown key answered ${JSON.stringify(unknown)}`);
        // Bad input answers ok:false with a reason, never a 500: an unknown action, no key, no version.
        for (const body of [{ key: keys.match, action: 'explode', version: 'x' }, { action: 'skip', version: 'x' }, { key: keys.match, action: 'skip' }]) {
          const bad = await route('/decisions/act', body);
          if (bad.ok !== false || !bad.reason) throw new Error(`${JSON.stringify(body)} answered ${JSON.stringify(bad)}, expected ok:false with a reason`);
        }
        await shot(page, 'decisions-approve');
      },
    },
    {
      // A skipped decision stays out while it is the version that was skipped; a change to it brings it back.
      name: 'decisions-skip',
      async run({ page }) {
        const probes = await makeProbes();
        const key = probes.keys.followUp;
        await openToday(page);
        await expectDecision(page, key, 'the follow-up in القرارات');
        await rowButton(page, key, 'Skip').click();
        await decisionRow(page, key).waitFor({ state: 'detached', timeout: 15000 });
        const [mark] = await markOf(key);
        if (!mark || mark.action !== 'SKIPPED' || mark.until !== null) throw new Error(`the skip left the mark ${JSON.stringify(mark)}`);
        await goneFromServer([key], 'after تخطي');
        await openToday(page);
        await expectNoDecision(page, key, 'a skipped decision', queueKeys);
        // Replay the task version, not the serialized receipt that wraps it.
        const replay = await route('/decisions/act', { key, action: 'skip', version: JSON.parse(mark.version).source });
        if (replay.ok !== false || !replay.reason) throw new Error('a second skip overrode the shared mark');
        if ((await markOf(key)).length !== 1) throw new Error('a second skip made a second mark');
        // Deleting the mark (كل القرارات المؤجلة) unskips; skipping again must restore the deleted row, not
        // stay silently trashed.
        await gql(`mutation { deleteDecisionMarks(filter: { name: { eq: ${JSON.stringify(key)} } }) { id } }`);
        await openToday(page);
        await expectDecision(page, key, 'the follow-up back in القرارات after its mark was deleted');
        await rowButton(page, key, 'Skip').click();
        await decisionRow(page, key).waitFor({ state: 'detached', timeout: 15000 });
        await goneFromServer([key], 'after skipping again over a deleted mark');
        const [again] = await markOf(key);
        if (!again || again.action !== 'SKIPPED') throw new Error(`skipping over a deleted mark left ${JSON.stringify(again)}`);
        await openToday(page);
        await expectNoDecision(page, key, 'a decision skipped again over a deleted mark', queueKeys);
        // The item changes (its date moves): the skip held for the version it saw.
        await gql(`mutation { updatePerson(id: "${probes.seller}", data: { followUpAt: "${new Date(Date.now() - 6 * DAY).toISOString()}" }) { id } }`);
        await openToday(page);
        await expectDecision(page, key, 'the follow-up back in القرارات after its date changed');
        await shot(page, 'decisions-skip');
      },
    },
    {
      // A snoozed decision stays out until its time; a mark whose time has passed shows it again.
      name: 'decisions-snooze',
      async run({ page }) {
        const probes = await makeProbes();
        const key = probes.keys.match;
        await openToday(page);
        await expectDecision(page, key, 'the match in القرارات');
        await rowButton(page, key, 'Snooze').click();
        for (const choice of ['One hour', 'Tomorrow morning', 'Next week']) await rowButton(page, key, choice).waitFor({ state: 'visible' });
        await rowButton(page, key, 'One hour').click();
        await decisionRow(page, key).waitFor({ state: 'detached', timeout: 15000 });
        const [mark] = await markOf(key);
        const wait = mark ? Date.parse(mark.until) - Date.now() : NaN;
        if (!mark || mark.action !== 'SNOOZED' || !(wait > 0.9 * HOUR && wait <= HOUR)) throw new Error(`the snooze left the mark ${JSON.stringify(mark)}, expected SNOOZED for about an hour`);
        await goneFromServer([key], 'after أجّل ساعة');
        await openToday(page);
        await expectNoDecision(page, key, 'a snoozed decision', queueKeys);
        // A snooze that is not in the future is refused.
        const past = await route('/decisions/act', { key, action: 'snooze', until: new Date(Date.now() - HOUR).toISOString(), version: mark.version });
        if (past.ok !== false) throw new Error(`a snooze to the past answered ${JSON.stringify(past)}`);
        // Its time passes: the mark's until moves into the past.
        await gql(`mutation { updateDecisionMark(id: "${mark.id}", data: { until: "${new Date(Date.now() - HOUR).toISOString()}" }) { id } }`);
        await openToday(page);
        await expectDecision(page, key, 'the match back in القرارات once its snooze passed');
        await shot(page, 'decisions-snooze');

        const reminder = probes.keys.followUp;
        const [before] = await probeQueue([reminder]);
        await rowButton(page, reminder, 'Snooze').click();
        await rowButton(page, reminder, 'Waiting for the client to reply').click();
        await rowButton(page, reminder, 'One hour').click();
        await decisionRow(page, reminder).waitFor({ state: 'detached', timeout: 15000 });
        await openToday(page);
        await expectNoDecision(page, reminder, 'deferred follow-up', queueKeys);
        await page.getByRole('button', { name: 'Reminder history' }).click();
        const history = (reason) => page.getByText(new RegExp(probes.tag + '.*' + reason));
        await history('Waiting for the client to reply').waitFor({ state: 'visible' });
        await page.evaluate((value) => { window.__reminderMarker = value; }, run);
        const stale = await route('/decisions/act', { key: reminder, version: before.version, action: 'approve' }, 'dad');
        if (stale.ok || (await callsOf(probes.seller)).length) throw new Error('another operator overrode the snooze');
        const reply = await gql(`mutation { createCall(data: { name: "رد تجربة ${run}", personId: "${probes.seller}", calledAt: "${new Date(Date.now() - 60000).toISOString()}", channel: PHONE, outcome: INTERESTED }) { id } }`);
        await expectDecision(page, reminder, 'a recorded reply wakes the reminder live');
        const [fresh] = await probeQueue([reminder]);
        if (fresh.version === before.version) throw new Error('new exchange did not change the revision');
        const second = await route('/decisions/act', {
          key: reminder, version: fresh.version, action: 'snooze', reason: 'طلب وقت تاني', until: new Date(Date.now() + HOUR).toISOString(),
        }, 'dad');
        if (second.ok !== true) throw new Error('second seat could not defer the revived reminder: ' + JSON.stringify(second));
        await decisionRow(page, reminder).waitFor({ state: 'detached', timeout: 15000 });
        await history('Client asked for more time').waitFor({ state: 'visible', timeout: 15000 });
        await goneFromServer([reminder], 'after the second seat snoozed again');
        // Correct the backdated time on the same exchange so the next revision
        // wakes the reminder without adding a second contact.
        await gql(`mutation { updateCall(id: "${reply.createCall.id}", data: { calledAt: "${new Date().toISOString()}" }) { id } }`);
        await expectDecision(page, reminder, 'the revised exchange wakes the second snooze live');
        if (await page.evaluate(() => window.__reminderMarker) !== run) throw new Error('the reminder page reloaded');
        await rowButton(page, reminder, 'Incorrect reminder · Do not log a call').click();
        await decisionRow(page, reminder).waitFor({ state: 'detached', timeout: 15000 });
        await openToday(page);
        await expectNoDecision(page, reminder, 'corrected reminder', queueKeys);
        if ((await markOf(reminder)).length !== 1 || (await callsOf(probes.seller)).length !== 1)
          throw new Error('correcting the reminder duplicated the mark or logged a contact');
        const kept = (await gql(`{ person(filter: { id: { eq: "${probes.seller}" } }) { followUpAt sellerStage } }`)).person;
        if (kept.sellerStage !== 'CALL' || kept.followUpAt !== before.dueAt) throw new Error('correction changed the lead');
      },
    },
    {
      // An answer to an item that changed between the page load and the click does nothing: the row comes
      // back with its new version and no mark or write was made for the old one.
      name: 'decisions-stale',
      async run({ page }) {
        const probes = await makeProbes();
        const key = probes.keys.followUp;
        await openToday(page);
        await expectDecision(page, key, 'the follow-up in القرارات');
        const [seen] = await probeQueue([key]);
        const moved = new Date(Date.now() - 6 * DAY).toISOString();
        await gql(`mutation { updatePerson(id: "${probes.seller}", data: { followUpAt: "${moved}" }) { id } }`);
        // The page still shows the old row: approve it. The server refuses, the list reloads.
        await rowButton(page, key, 'Followed up').click();
        await page.getByText('The decision changed. Refresh the list.', { exact: false }).waitFor({ state: 'visible', timeout: 15000 });
        await decisionRow(page, key).waitFor({ state: 'visible', timeout: 15000 });
        const person = (await gql(`{ person(filter: { id: { eq: "${probes.seller}" } }) { followUpAt } }`)).person;
        if (Date.parse(person.followUpAt) !== Date.parse(moved)) throw new Error(`a stale approve wrote: the follow-up date reads ${person.followUpAt}, expected ${moved}`);
        const [fresh] = await probeQueue([key]);
        if (!fresh || fresh.version === seen.version) throw new Error(`the reloaded row still has the old version ${seen.version}`);
        // The old version is refused for each answer, and no mark is written.
        for (const body of [{ action: 'approve' }, { action: 'skip' }, { action: 'snooze', until: new Date(Date.now() + HOUR).toISOString() }]) {
          const stale = await route('/decisions/act', { key, version: seen.version, ...body });
          if (stale.ok !== false || !stale.reason) throw new Error(`a stale ${body.action} answered ${JSON.stringify(stale)}`);
        }
        if ((await markOf(key)).length) throw new Error('a stale answer left a decision mark');
        // The fresh version is taken.
        const taken = await route('/decisions/act', { key, action: 'skip', version: fresh.version });
        if (taken.ok !== true) throw new Error(`the fresh version answered ${JSON.stringify(taken)}`);
      },
    },
    {
      // Edit opens the record the decision is about: the listing of a call, the match, the person.
      name: 'decisions-edit',
      async run({ page }) {
        const probes = await makeProbes();
        await gql(`mutation { updatePerson(id: "${probes.buyer}", data: { buyerStage: FEE_AGREED }) { id } }`);
        const buyerKey = toBookKey(probes.buyer);
        made.keys.push(buyerKey);
        for (const [key, path, record] of [
          [probes.notReady, 'listing', probes.matchListing],
          [buyerKey, 'person', probes.buyer],
          [probes.keys.call, 'listing', probes.listing],
          [probes.keys.match, 'match', probes.match],
          [probes.keys.followUp, 'person', probes.seller],
        ]) {
          await openToday(page);
          await expectDecision(page, key, `${key} in القرارات`);
          const edit = rowButton(page, key, 'Edit');
          await edit.scrollIntoViewIfNeeded();
          const start = await edit.evaluate((button) => button.getBoundingClientRect().top);
          const today = page.url();
          await edit.click();
          await page.waitForURL(new RegExp(`/object/${path}/${record}`), { timeout: 15000 });
          await page.goBack();
          await page.waitForURL(today);
          await expectDecision(page, key, `returned to ${key} in القرارات`);
          await page.waitForFunction(({ key, start }) => {
            const button = document.activeElement;
            return button?.getAttribute('data-testid') === `decision-edit-${key}` &&
              button.textContent === 'Edit' && Math.abs(button.getBoundingClientRect().top - start) < 2;
          }, { key, start }, { timeout: 15000 });
          await page.goForward();
          await page.waitForURL(new RegExp(`/object/${path}/${record}`), { timeout: 15000 });
          await page.reload();
          if (!page.url().includes(`/object/${path}/${record}`)) throw new Error(`تعديل on ${key} ended at ${page.url()}`);
        }
        // Off the probe's page before cleanup deletes it: an open record page asks for its record again.
        await openToday(page);
      },
    },
    {
      // The lead lifecycle's types: a reminder per step (the tasks lead-lifecycle makes, here made directly) and
      // today's booked time. كلمته logs one Call however often it is clicked and closes the task; the close step
      // and the booking have nothing to approve.
      name: 'decisions-lead-types',
      async run({ page }) {
        const tag = `${run}-${++n}`;
        const lead = (await gql(`mutation { createPerson(data: { name: { firstName: "ساكت", lastName: ${JSON.stringify(`قرار تجربة ${tag}`)} }, buyerStage: STARTED }) { id } }`)).createPerson.id;
        const booked = (await gql(`mutation { createPerson(data: { name: { firstName: "محجوز", lastName: ${JSON.stringify(`قرار تجربة ${tag}`)} }, buyerStage: CALL_BOOKED,
          bookedAt: "${new Date().toISOString()}" }) { id } }`)).createPerson.id;
        made.people.push(lead, booked);
        const tasks = {};
        for (const [step, kind, title] of [['nudge', 'LEAD_NUDGE', 'عميل ساكت · مفيش تواصل'], ['escalation', 'LEAD_ESCALATION', 'لسه ساكت · مفيش تواصل'], ['close', 'LEAD_CLOSE', 'نقفله ضاع؟ · مفيش تواصل']]) {
          tasks[step] = (await gql(`mutation { createTask(data: { title: ${JSON.stringify(`${title}: ساكت قرار تجربة ${tag}`)}, taskKind: ${kind}, status: TODO,
            dueAt: "${new Date(Date.now() - HOUR).toISOString()}" }) { id } }`)).createTask.id;
          await gql(`mutation { createTaskTarget(data: { taskId: "${tasks[step]}", targetPersonId: "${lead}" }) { id } }`);
          made.tasks.push(tasks[step]);
        }
        const keys = { nudge: leadKey('nudge', tasks.nudge), escalation: leadKey('escalation', tasks.escalation), close: leadKey('close', tasks.close), booking: bookingKey(booked) };
        made.keys.push(...Object.values(keys));
        await openToday(page);
        for (const [key, chip, label] of [[keys.nudge, 'Inactive lead', 'Contacted'], [keys.escalation, 'Still inactive', 'Contacted'], [keys.close, 'Mark as lost?', null], [keys.booking, 'Appointment today', null]]) {
          await expectDecision(page, key, `${key} in القرارات`);
          if (!(await decisionRow(page, key).getByText(chip, { exact: true }).count())) throw new Error(`${key} has no ${chip} chip`);
          await expectTaskActions(decisionRow(page, key), key, {
            personId: key === keys.booking ? booked : lead, approve: label, reminder: Boolean(label),
          });
        }
        const [served] = await probeQueue([keys.nudge]);
        await rowButton(page, keys.nudge, 'Contacted').click();
        await decisionRow(page, keys.nudge).waitFor({ state: 'detached', timeout: 15000 });
        const task = (await gql(`{ task(filter: { id: { eq: "${tasks.nudge}" } }) { status } }`)).task;
        if (task.status !== 'DONE') throw new Error(`the nudge is ${task.status} after كلمته, expected DONE`);
        const again = await route('/decisions/act', { key: keys.nudge, action: 'approve', version: served.version });
        if (again.ok !== false) throw new Error(`a second كلمته answered ${JSON.stringify(again)}`);
        // Two approves at once on the escalation: one Call, from the task's own id.
        const [escalation] = await probeQueue([keys.escalation]);
        const attempts = await Promise.all(['verify', 'dad'].map((account) =>
          route('/decisions/act', { key: keys.escalation, action: 'approve', version: escalation.version }, account)));
        if (attempts.filter((answer) => answer.ok).length !== 1) throw new Error('expected one winning operator: ' + JSON.stringify(attempts));
        const logged = await callsOf(lead);
        if (logged.length !== 2 || logged.some((c) => c.name !== 'متابعة من اليوم' || c.outcome !== null)) {
          throw new Error(`كلمته on two reminders (one clicked twice at once) logged ${JSON.stringify(logged)}, expected two calls`);
        }
        await goneFromServer([keys.nudge, keys.escalation], 'after كلمته');
        await openToday(page);
        await expectNoDecision(page, keys.nudge, 'an approved reminder', queueKeys);
        await expectDecision(page, keys.close, 'the close reminder still in القرارات');
        await shot(page, 'decisions-lead-types');
      },
    },
    {
      // Viewings still to book (#74): a buyer who agreed the fee with nothing booked is on the queue with no approve;
      // booking a viewing clears it, and cancelling that viewing brings it back as a rebooking.
      name: 'decisions-viewing-to-book',
      async run({ page }) {
        const tag = `${run}-${++n}`;
        const buyer = (await gql(`mutation { createPerson(data: { name: { firstName: "معاينة", lastName: ${JSON.stringify(`قرار تجربة ${tag}`)} }, buyerStage: FEE_AGREED }) { id } }`)).createPerson.id;
        made.people.push(buyer);
        const key = toBookKey(buyer);
        made.keys.push(key);
        await openToday(page);
        await expectDecision(page, key, 'a fee-agreed buyer with no viewing in القرارات');
        const row = decisionRow(page, key);
        if (!(await row.getByText('Book a viewing', { exact: true }).count())) throw new Error(`${key} has no Book a viewing chip`);
        if (!(await row.getByText(/Viewing needed/).count())) throw new Error(`${key} reads ${JSON.stringify(await row.innerText())}`);
        await expectTaskActions(row, key, { personId: buyer });

        const viewing = (await gql(`mutation { createViewing(data: { name: ${JSON.stringify(`معاينة قرار تجربة ${tag}`)}, buyerId: "${buyer}", status: BOOKED,
          startsAt: "${new Date(Date.now() + 24 * HOUR).toISOString()}" }) { id } }`)).createViewing.id;
        made.viewings.push(viewing);
        await goneFromServer([key], 'after a viewing was booked');
        await openToday(page);
        await expectNoDecision(page, key, 'a buyer with a booked viewing', queueKeys);

        await gql(`mutation { updateViewing(id: "${viewing}", data: { status: CANCELLED }) { id } }`);
        await openToday(page);
        await expectDecision(page, key, 'the buyer again after the viewing was cancelled');
        if (!(await decisionRow(page, key).getByText(/Viewing cancelled\. Reschedule it\./).count())) throw new Error(`after the cancel ${key} reads ${JSON.stringify(await decisionRow(page, key).innerText())}`);
        await expectTaskActions(row, key, { personId: buyer });
        await shot(page, 'decisions-viewing-to-book');
      },
    },
    {
      name: 'cleanup-decisions',
      async run({ page }) {
        // A new match whose buyer, or whose listing, went to the trash leaves the queue with them (#167).
        const noBuyer = await makeProbes();
        const noListing = await makeProbes();
        if ((await probeQueue([noBuyer.keys.match, noListing.keys.match])).length !== 2) throw new Error('the two probe matches are not in the queue before the trash');
        await gql(`mutation { deletePerson(id: "${noBuyer.buyer}") { id } }`);
        await gql(`mutation { deleteListing(id: "${noListing.matchListing}") { id } }`);
        await goneFromServer([noBuyer.keys.match], 'a match whose buyer is trashed');
        await goneFromServer([noListing.keys.match], 'a match whose listing is trashed');
        await removeProbes();
        await goneFromServer(made.keys, 'after cleanup');
        await openToday(page);
        for (const key of made.keys) await expectNoDecision(page, key, 'a probe decision after cleanup', queueKeys);
        await shot(page, 'cleanup-decisions');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'decisions', order: 70, steps: decisionsSteps };
