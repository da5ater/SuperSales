import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, TEST, untilServer, workspaceApi } from './api.mjs';
import { openTab } from './tabs.mjs';
import { compareViewingOffers, readStudy } from './viewing-study.mjs';

export const approvedScriptSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const api = workspaceApi({ SERVER, DEV });
  const { graphql, untilSaved, removeEventsAbout, route, signIn } = api;
  const gql = (query) => graphql(OURS, query);
  const key = 'pilot-' + randomUUID();
  const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const details = {
    owner: 'Fictional team', hypothesis: 'A choice makes the invitation clearer', eligibility: 'Pilot buyers',
    guardrails: 'Manual only', sourceChannel: 'Sample poster', startsOn: day(-2), endsOn: day(20),
    check_after: day(21), keep_rule: 'Ten replies', drop_rule: 'Zero replies', script: 'Would a video viewing help?',
  };
  const words = 'Would you like a video tour tomorrow?';
  const whatsapp = 'A video tour is available tomorrow.';
  const buyers = [];
  let buyer;
  let deal;
  let variable;

  const drafts = async () => {
    const { variables } = await gql(`{ variables(filter: { scriptDraft: { like: "%${key}%" } }) { edges { node { id scriptDraft } } } }`);
    return variables.edges.map(({ node }) => {
      const draft = JSON.parse(node.scriptDraft);
      assert.equal(draft.variableId, node.id);
      return draft;
    }).filter((draft) => draft.key === key);
  };

  const cleanup = async () => {
    if (!buyer) return;
    const ids = [];
    const remove = async (plural, field, value) => {
      if (!value) return;
      const filter = `{ ${field}: { in: ${JSON.stringify([value].flat())} } }`;
      const mutation = 'delete' + plural[0].toUpperCase() + plural.slice(1);
      const removed = await gql(`mutation { ${mutation}(filter: ${filter}) { id } }`);
      ids.push(...removed[mutation].map(({ id }) => id));
      assert.equal((await gql(`{ ${plural}(filter: ${filter}) { totalCount } }`))[plural].totalCount, 0);
    };
    await remove('dealVariables', 'dealId', deal);
    await remove('dealPayments', 'dealId', deal);
    await remove('deals', 'id', deal);
    await remove('viewings', 'buyerId', buyers);
    await remove('calls', 'personId', buyers);
    await remove('people', 'id', buyers);
    for (const draft of await drafts()) await remove('variables', 'id', draft.variableId);
    await removeEventsAbout([...ids, ...buyers, deal, variable]);
    assert.deepEqual(await drafts(), []);
    buyer = null;
  };

  const checkRead = async (plural, id, field, value) => {
    const query = `{ ${plural}(filter: { id: { eq: "${id}" } }) { edges { node { id ${field} } } } }`;
    assert.equal((await graphql(TEST, query))[plural].edges.length, 0);
    const read = async (seat) => (await fetch(SERVER + '/graphql', {
      method: 'POST', headers: { Authorization: 'Bearer ' + await signIn(seat), 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    })).json();
    const admin = await read('verify');
    assert.ok(admin.data[plural].edges[0].node[field].includes(value));
    const agent = await read('agent');
    assert.ok(agent.errors?.length || !agent.data[plural].edges[0]?.node[field]);
    assert.ok(!JSON.stringify(agent).includes(value));
  };

  const withSeat = async (page, seat, visit) => {
    const account = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours[seat];
    const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } });
    try {
      const other = await context.newPage();
      other.setDefaultTimeout(20000);
      await other.goto(FRONT + '/welcome?locale=en');
      const email = other.getByPlaceholder('Email');
      const viaEmail = other.getByRole('button', { name: 'Continue with Email' });
      await email.or(viaEmail).first().waitFor();
      if (await viaEmail.isVisible()) await viaEmail.click();
      await email.fill(account.email);
      await other.getByRole('button', { name: 'Continue', exact: true }).click();
      await other.getByPlaceholder('Password').fill(account.password);
      await other.getByRole('button', { name: 'Sign in' }).click();
      await other.getByPlaceholder('Password').waitFor({ state: 'hidden' });
      await other.getByText(account.locale === 'en' ? 'Today' : 'اليوم', { exact: true }).first().waitFor();
      try {
        await visit(other);
      } catch (error) {
        await shot(other, 'approved-script-failure-' + seat);
        throw error;
      }
    } finally {
      await context.close();
    }
  };

  const createBuyer = async (first) => {
    const { createPerson } = await gql(`mutation { createPerson(data: { name: { firstName: "${first}", lastName: "تجربة ${key}" }, buyerStage: QUALIFIED }) { id } }`);
    buyers.push(createPerson.id);
    return createPerson.id;
  };

  const openBuyer = async (page, id = buyer) => {
    await page.goto(FRONT + '/object/person/' + id);
    const start = page.getByTestId('call-start');
    await openTab(page, 'Client', { shows: start });
    await start.waitFor();
  };

  const startCall = async (page, id) => {
    await openBuyer(page, id);
    await page.getByTestId('call-start').click();
    await page.getByTestId('call-outcome-SPOKE').waitFor();
  };

  const steps = [{
    name: 'approved-script',
    async run({ page }) {
      buyer = await createBuyer('سلمى');
      deal = (await gql(`mutation { createDeal(data: { name: "Pilot ${key}", buyerId: "${buyer}" }) { id } }`)).createDeal.id;
      await page.goto(FRONT);
      await page.getByText('Funnel', { exact: true }).first().click();
      await page.waitForURL(/\/page\//);
      const funnel = page.url();
      const control = (id) => page.getByTestId('script-' + id);
      await control('open').press('Enter');
      await control('key').fill(key);
      const pick = async (field, value) => {
        await control('pick-' + field).click();
        await control('input-' + field).fill(value);
      };
      await pick('type', 'script');
      await pick('result', 'Omit this example');
      await control('pick-result').press('Space');
      const preview = async () => {
        await control('preview').press('Enter');
        await control('confirm').waitFor();
        assert.ok(!(await control('preview-values').innerText()).includes('Omit this example'));
        await control('confirm').click();
        await control('confirm').waitFor({ state: 'hidden' });
      };
      await preview();
      await control('edit-owner').waitFor();
      const [initial] = await drafts();
      variable = initial.variableId;
      assert.deepEqual(initial.selected, { type: 'script' });
      assert.ok(!JSON.stringify(initial).includes('Omit this example'));
      await preview();
      assert.deepEqual(await drafts(), [initial]);
      const extended = {
        area: 'Sample block', status: 'idea', effort: 'small', idea_from: 'Mock session', tested_on: day(-3),
        result: 'Unknown', keep_rule: 'Eight replies', drop_rule: 'No replies', check_after: day(21),
        evidence_channels: 'Manual', rules_status: 'Draft',
      };
      for (const [field, value] of Object.entries(extended)) await pick(field, value);
      await preview();
      const [updated] = await drafts();
      assert.equal(updated.variableId, variable);
      assert.notEqual(updated.sourceRevision, initial.sourceRevision);
      assert.deepEqual(updated.selected, { type: 'script', ...extended });
      await control('preview').click();
      await control('confirm').waitFor();
      await control('edit-owner').fill('Pending change');
      await control('confirm').waitFor({ state: 'hidden' });
      assert.equal(await control('preview').isDisabled(), true);
      for (const [field, value] of Object.entries(details)) await control('edit-' + field).fill(value);
      await control('save').click();
      await page.locator('[data-testid="script-approve"]:enabled').waitFor();
      await control('input-area').fill('Unsaved change');
      await page.locator('[data-testid="script-approve"]:disabled').waitFor();
      assert.equal(await control('approve').isDisabled(), true);
      await control('input-area').fill(extended.area);
      await control('approve').click();
      await control('version').waitFor();
      const [approved] = await drafts();
      const { versionId } = approved.approved;
      assert.deepEqual(approved.approved.fields, details);
      assert.ok((await control('version').innerText()).includes(versionId));
      await shot(page, 'approved-script-version');

      await startCall(page);
      const option = control('option-' + variable);
      await option.click();
      await page.getByText('Without recorded words, only the assignment counts for the call.').waitFor();
      await page.getByTestId('call-outcome-SPOKE').click();
      await control('words').fill(words);
      await control('simulate').click();
      await control('whatsapp').fill(whatsapp);
      await control('deal-' + deal).click();
      await page.getByTestId('call-save').click();
      await page.getByTestId('call-save').filter({ hasText: 'Call recorded' }).waitFor();
      const call = await untilSaved('calls', `{ personId: { eq: "${buyer}" } }`, 'id scriptEvidence channel outcome', { channel: 'PHONE', outcome: 'SPOKE' });
      const evidence = JSON.parse(call.scriptEvidence);
      assert.equal(evidence.assignmentId, call.id);
      for (const [field, value] of Object.entries({ buyerId: buyer, dealId: deal, variableId: variable, versionId, words, whatsapp, script: details.script })) {
        assert.equal(evidence[field], value);
      }
      assert.ok(!call.scriptEvidence.includes(details.hypothesis));
      const link = await untilSaved('dealVariables', `{ dealId: { eq: "${deal}" } }`, 'variableId name shown', { variableId: variable, shown: true });
      assert.ok(link.name.includes(versionId) && link.name.includes(call.id));
      await page.goto(FRONT + '/object/deal/' + deal);
      await page.reload();
      await openTab(page, 'Variables', { shows: page.getByText(link.name, { exact: true }).first() });
      await shot(page, 'approved-script-deal');

      await compareViewingOffers({
        page, shot, funnel, api, key, details, evidence, createBuyer, startCall, drafts,
      });

      await page.goto(funnel);
      await control('open').click();
      await control('load-' + variable).click();
      await control('input-keep_rule').fill('Twelve replies');
      await preview();
      await control('conflict').waitFor();
      assert.equal(await control('edit-keep_rule').inputValue(), details.keep_rule);
      const replacement = 'Would you prefer a walk-through?';
      await control('edit-script').fill(replacement);
      await control('save').click();
      await untilServer('edited script', drafts, ([draft]) => draft.fields.script === replacement);
      const client = await page.context().newPage();
      try {
        await openBuyer(client);
        await control('pause').click();
        await control('paused').waitFor();
        await client.getByTestId('call-start').click();
        await client.getByTestId('script-options').waitFor();
        assert.equal(await client.getByTestId('script-option-' + variable).count(), 0);
        await shot(client, 'approved-script-paused');
      } finally {
        await client.close();
      }
      await page.goto(funnel);
      await page.reload();
      await page.getByTestId('buyer-history-select').selectOption(buyer);
      const history = control('history-' + call.id);
      await history.waitFor();
      await history.locator('a[href="/object/deal/' + deal + '"]').waitFor();
      for (const channel of ['phone', 'whatsapp']) {
        const exposure = page.getByTestId('buyer-history-exposure-' + call.id + '.' + channel);
        assert.equal(await exposure.getAttribute('href'), '/object/call/' + call.id);
      }
      await history.getByTestId('script-limits').filter({ hasText: 'One call is not enough to decide' }).waitFor();
      const text = await history.innerText();
      for (const expected of [versionId, words, whatsapp, details.script]) assert.ok(text.includes(expected), 'Missing original evidence: ' + expected);
      assert.ok(!text.includes(replacement));
      await shot(page, 'approved-script-history');
      console.log('     Synthetic script trace', JSON.stringify({ route: new URL(funnel).pathname, buyer, deal, variable, call: call.id, versionId, calledAt: evidence.calledAt }));

      await checkRead('variables', variable, 'scriptDraft', key);
      await checkRead('calls', call.id, 'scriptEvidence', words);
      assert.equal((await route('/scripts', { action: 'list' }, 'agent')).ok, false);
      await withSeat(page, 'agent', async (agent) => {
        await startCall(agent);
        assert.equal(await agent.getByTestId('script-options').count(), 0);
        assert.ok(!(await agent.locator('body').innerText()).includes(words));
        await shot(agent, 'approved-script-restricted');
      });
      await withSeat(page, 'owner', async (ar) => {
        await ar.setViewportSize({ width: 390, height: 844 });
        await ar.goto(funnel);
        await ar.getByTestId('script-open').click();
        await ar.getByTestId('script-load-' + variable).click();
        const version = ar.getByTestId('script-version');
        await version.scrollIntoViewIfNeeded();
        assert.ok((await version.innerText()).includes(versionId));
        assert.equal(await ar.getByTestId('script-panel').evaluate((node) => getComputedStyle(node).direction), 'rtl');
        const box = await version.boundingBox();
        assert.ok(box && box.x >= -1 && box.x + box.width <= 391);
        await shot(ar, 'approved-script-rtl');
        await readStudy(ar, true);
        await shot(ar, 'viewing-study-rtl');
      });
    },
  }, { name: 'cleanup-approved-script', run: cleanup }];
  steps.cleanup = cleanup;
  return steps;
};

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'approved-script',
  order: 141,
  steps: approvedScriptSteps,
  scope: [
    { glob: '.claude/skills/verify/viewing-study.mjs', why: 'comparison after the approved call' },
    { glob: '.claude/skills/verify/tabs.mjs', why: 'opens buyer and deal tabs' },
    { glob: `${src}/scripts/{approved,call-evidence,draft,exposure,study,comparison}.ts`, why: 'approved drafts, assignments and exposure' },
    { glob: `${src}/logic-functions/{scripts,buyer-context,funnel-rates}.logic-function.ts`, why: 'approval, call and history routes' },
    { glob: `${src}/objects/{call,deal,deal-payment,deal-variable,variable,viewing}.object.ts`, why: 'records used to store and read script versions' },
    { glob: `${src}/page-layouts/{funnel,deal-record-page}.page-layout.ts`, why: 'reports and the linked deal' },
    { glob: `${src}/front-components/{script-panel,viewing-study,buyer-context.front-component,buyer-history,buyer-priority,call-panel,contact-permission,funnel-rates.front-component,nurture,price-explanation,price-sources.front-component}.tsx`, why: 'buyer and report controls' },
    { glob: `${src}/front-components/{app-route,serialized-value}.ts`, why: 'input and submission' },
    { glob: `${src}/decisions/{buyer-priority,buyer-today,call-actions,call-session,contact-permission,gate,io,nurture,queue,rank,reminders}.ts`, why: 'buyer context and manual calls' },
    { glob: `${src}/fields/{finishings,person-stages,property-types,type-facts}.ts`, why: 'buyer stages and requests' },
    { glob: `${src}/fields/person-{buyer-stage,lead-source,seller-stage}.field.ts`, why: 'buyer details' },
    { glob: `${src}/jobs/{buyer-history,buyer-observations,buyers-waiting,collection-gap,commission,contact-permission,deal-money,freshness,funnel-rates,market,match-run,match,monthly-plan,monthly-target,nurture-run,nurture,partner-terms,price-audit,proposals}.ts`, why: 'call context and funnel history' },
    { glob: `${src}/command-center/crm/{events,labels}.ts`, why: 'buyer events' },
    { glob: `${src}/pricing/{comparisons,display,range,read,reference}.ts`, why: 'matches on a manual call' },
    { glob: `${src}/vivia/{answer,question-visibility,update-guards}.ts`, why: 'questions in buyer context' },
  ],
};
