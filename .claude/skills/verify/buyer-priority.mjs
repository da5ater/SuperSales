import assert from 'node:assert/strict';

import { OURS, workspaceApi } from './api.mjs';
import { openTab } from './tabs.mjs';

export const buyerPrioritySteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const reason = `متابعة تجربة ${run}`;
  const { graphql, untilSaved, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  let buyer;
  let createdAt;
  let call;
  let snapshot;

  const openPriority = async (page) => {
    await page.goto(`${FRONT}/object/person/${buyer}`);
    const open = page.getByTestId('priority-open');
    await openTab(page, 'Client', { shows: open });
    await open.click();
    await page.getByTestId('priority-current').waitFor();
  };

  const removeProbes = async () => {
    if (!buyer) return;
    const about = JSON.stringify([buyer, call].filter(Boolean));
    const { opsEvents } = await gql(`{ opsEvents(filter: { eventType: { eq: "crm.buyer.snapshot" },
      occurredAt: { gte: "${createdAt}" } },
      orderBy: [{ occurredAt: DescNullsLast }], first: 200) { edges { node { id payload } } } }`);
    const snapshots = opsEvents.edges.map(({ node }) => node)
      .filter(({ payload }) => payload.buyers?.some((b) => b.id === buyer && b.history.some((h) => h.reason === reason)))
      .map(({ id }) => id);
    if (snapshots.length) await gql(`mutation { deleteOpsEvents(filter: { id: { in: ${JSON.stringify(snapshots)} } }) { id } }`);
    if (call) await gql(`mutation { deleteCalls(filter: { id: { eq: "${call}" } }) { id } }`);
    await gql(`mutation { deletePeople(filter: { id: { eq: "${buyer}" } }) { id } }`);
    await removeEventsAbout([buyer, call]);
    const saved = [...snapshots, snapshot].filter(Boolean);
    const left = await gql(`{
      people(filter: { id: { eq: "${buyer}" } }) { totalCount }
      ${call ? `calls(filter: { id: { eq: "${call}" } }) { totalCount }` : ''}
      opsEvents(filter: { or: [{ subjectId: { in: ${about} } }, { personId: { eq: "${buyer}" } }
        ${saved.length ? `{ id: { in: ${JSON.stringify(saved)} } }` : ''}] }) { totalCount }
    }`);
    for (const [type, rows] of Object.entries(left)) assert.equal(rows.totalCount, 0, `buyer priority left live ${type}`);
    buyer = null;
  };

  const steps = [
    {
      name: 'buyer-priority',
      async run({ page }) {
        ({ id: buyer, createdAt } = (await gql(`mutation { createPerson(data: { name: { firstName: "أولوية", lastName: "تجربة ${run}" },
          buyerStage: QUALIFIED, temperature: WARM }) { id createdAt } }`)).createPerson);
        await untilSaved('opsEvents', `{ subjectId: { eq: "${buyer}" }, eventType: { eq: "crm.person.created" } }`,
          'personId', { personId: buyer });
        const calledAt = new Date(Date.now() - 3_600_000);
        call = (await gql(`mutation { createCall(data: { name: "مكالمة تجربة ${run}", personId: "${buyer}",
          calledAt: "${calledAt.toISOString()}", channel: PHONE, outcome: NO_ANSWER }) { id } }`)).createCall.id;

        await openPriority(page);
        const priority = (name) => page.getByTestId('priority-' + name);
        await priority('reason').fill(reason);
        await priority('mark').click();
        await priority('history').getByText(reason, { exact: true }).waitFor();
        await priority('current').getByText('Manual selection alone does not establish interest.').waitFor();
        await priority('save').click();
        await page.getByText('Ranking saved for comparison.', { exact: true }).waitFor();
        snapshot = await priority('snapshots').inputValue();
        assert.ok(snapshot, 'the saved comparison has an event ID');
        await untilSaved('opsEvents', snapshot, 'eventType', { eventType: 'crm.buyer.snapshot' });
        await untilSaved('people', buyer, 'temperature', { temperature: 'WARM' });

        await gql(`mutation { updateCall(id: "${call}", data: { outcome: INTERESTED }) { id } }`);
        await openPriority(page);
        await priority('history').getByText(reason, { exact: true }).waitFor();
        assert.equal(await priority('snapshots').inputValue(), snapshot);
        const source = priority('source-' + call);
        assert.equal(await source.getAttribute('href'), '/object/call/' + call);
        assert.match(await source.innerText(), /· Interested ·/);
        const link = `a[href="/object/person/${buyer}"]`;
        await priority('list-selected').first().locator(link).waitFor();
        const comparison = priority('comparison');
        await comparison.getByTestId('priority-list-manual').locator(link).waitFor();
        assert.equal(await comparison.getByTestId('priority-list-selected').locator(link).count(), 0);
        await priority('outcomes').click();
        const frozen = priority('frozen-' + call);
        assert.equal(await frozen.getAttribute('href'), '/object/call/' + call);
        const date = await page.evaluate((at) => new Date(at).toLocaleDateString('en', {
          timeZone: 'Africa/Cairo', dateStyle: 'medium',
        }), calledAt.toISOString());
        const original = await frozen.innerText();
        assert.match(original, /· No answer ·/);
        assert.ok(original.includes(date), `expected the call date ${date} in ${original}`);
        await priority('outcome-' + buyer).getByText(/After ranking · Outcome unknown/).waitFor();
        await frozen.scrollIntoViewIfNeeded();
        await shot(page, 'buyer-priority-frozen');
      },
    },
    { name: 'cleanup-buyer-priority', run: removeProbes },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'buyer-priority',
  order: 211,
  steps: buyerPrioritySteps,
  scope: [
    { glob: '.claude/skills/verify/tabs.mjs', why: 'opens the customer tab' },
    { glob: `${src}/logic-functions/{buyer-priority,buyer-context,crm-person-created}.logic-function.ts`, why: 'customer, ranking and creation event' },
    { glob: `${src}/objects/{call,ops-event}.object.ts`, why: 'dated calls and saved choices' },
    { glob: `${src}/fields/{person-temperature,person-buyer-stage,person-seller-stage,person-merged-into,calls-on-person}.field.ts`, why: 'lead fields on the customer' },
    { glob: `${src}/fields/{person-stages,property-types,finishings}.ts`, why: 'customer and offer labels' },
    { glob: `${src}/front-components/{buyer-context.front-component,buyer-priority,call-panel,price-explanation,price-sources.front-component}.tsx`, why: 'customer tab and its controls' },
    { glob: `${src}/front-components/{app-route,serialized-value}.ts`, why: 'reason input and route calls' },
    { glob: `${src}/decisions/{buyer-priority,buyer-today,call-actions,call-session,display,gate,io,queue,rank,reminders}.ts`, why: 'priority and customer actions' },
    { glob: `${src}/command-center/crm/{events,labels}.ts`, why: 'customer event history' },
    { glob: `${src}/jobs/{buyers-waiting,funnel-rates,market,match-run,match,monthly-target,price-audit,proposals}.ts`, why: 'Cairo day and buyer context' },
    { glob: `${src}/pricing/{comparisons,display,range,read,reference}.ts`, why: 'prices in buyer context' },
    { glob: `${src}/vivia/{question-visibility,update-guards}.ts`, why: 'buyer context questions' },
    { glob: `${src}/pulse/new-listings.ts`, why: 'signed-in member identity' },
  ],
};
