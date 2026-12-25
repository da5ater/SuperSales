import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, TEST, workspaceApi } from './api.mjs';
import { openTab } from './tabs.mjs';
import { openToday } from './today.mjs';

const fields = 'whatsappConsentScope whatsappConsentAt whatsappConsentHow whatsappWithdrawnAt inLeadsGroup onBroadcastList';

export const permissionSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql, route, untilSaved, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const run = Date.now();
  let buyer, wish, second;
  const open = async (page, title = 'Client') => {
    await page.goto(FRONT + '/object/person/' + buyer);
    await openTab(page, title, { shows: page.getByTestId('permission-result') });
  };
  const preview = async (page, list) => {
    const response = page.waitForResponse(r => r.url().endsWith('/s/contact-permission') && r.request().postDataJSON()?.action === 'prepare');
    await page.getByTestId('permission-prepare').click();
    assert.equal((await (await response).json()).ok, true);
    const link = 'a[href="/object/person/' + buyer + '"]';
    await page.getByTestId('permission-' + list).locator(link).waitFor();
    const other = list === 'eligible' ? 'excluded' : 'eligible';
    assert.equal(await page.getByTestId('permission-' + other).locator(link).count(), 0);
  };
  const cleanup = async () => {
    await second?.close();
    second = null;
    if (!buyer) return;
    if (wish) await gql('mutation { deleteWishes(filter: { id: { eq: "' + wish + '" } }) { id } }');
    await gql('mutation { deletePeople(filter: { id: { eq: "' + buyer + '" } }) { id } }');
    await removeEventsAbout([buyer, wish].filter(Boolean));
    const left = await gql(`{ people(filter: { id: { eq: "${buyer}" } }) { totalCount }
      wishes(filter: { buyerId: { eq: "${buyer}" } }) { totalCount }
      opsEvents(filter: { personId: { eq: "${buyer}" } }) { totalCount } }`);
    for (const [type, rows] of Object.entries(left)) assert.equal(rows.totalCount, 0, type);
    buyer = null;
  };
  const openArabic = async (page) => {
    second = await page.context().browser().newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const dad = await second.newPage();
    const { email, password } = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours.dad;
    await dad.goto(FRONT + '/welcome?locale=en');
    const via = dad.getByRole('button', { name: 'Continue with Email' });
    await dad.getByPlaceholder('Email').or(via).first().waitFor();
    if (await via.isVisible()) await via.click();
    await dad.getByPlaceholder('Email').fill(email);
    await dad.getByRole('button', { name: 'Continue', exact: true }).click();
    await dad.getByPlaceholder('Password').fill(password);
    await dad.getByRole('button', { name: 'Sign in' }).click();
    await dad.getByPlaceholder('Password').waitFor({ state: 'hidden' });
    await dad.getByText('اليوم', { exact: true }).first().waitFor();
    await open(dad, 'العميل');
    return dad;
  };
  const draft = async (page, row, status) => {
    const pending = page.waitForResponse(response => response.url().endsWith('/s/decisions')
      && response.request().postDataJSON()?.monthly === 'draft' && response.request().postDataJSON().personId === buyer);
    await row.getByTestId('nurture-draft').click();
    const response = await pending;
    const result = await response.json();
    assert.equal(result.status, status);
    if (status === 'private') {
      assert.match(result.text, /^Hello Sami .*home values in your area\?$/);
      await row.getByText(result.text, { exact: true }).waitFor();
      await row.getByText(/Private draft · unsent/).waitFor();
    } else {
      assert.deepEqual(result, { status: 'blocked' });
      await row.getByText(/No verified permission for home value updates/).waitFor();
      assert.equal(await row.getByText(/Private draft · unsent/).count(), 0);
    }
    return response.request().postDataJSON().version;
  };
  const steps = [{
    name: 'contact-permission-monthly',
    async run({ page }) {
      const createdAt = new Date(run - 40 * 86_400_000).toISOString();
      buyer = (await gql(`mutation { createPerson(data: { name: { firstName: "Sami", lastName: "Monthly ${run}" },
        createdAt: "${createdAt}", sellerStage: LOST, buyerStage: QUALIFIED, inLeadsGroup: true, onBroadcastList: true }) { id } }`)).createPerson.id;
      await untilSaved('opsEvents', `{ subjectId: { eq: "${buyer}" }, eventType: { eq: "crm.person.created" } }`, 'personId', { personId: buyer });
      const tabs = [];
      try {
        await open(page);
        const client = page.getByTestId('nurture-row');
        const version = await draft(page, client, 'blocked');
        assert.ok(version);
        for (const scope of ['REQUEST_ONLY', 'SIMILAR_LISTINGS', 'HOME_VALUE']) {
          await page.getByTestId('permission-scope').selectOption(scope);
          await page.getByTestId('permission-method').selectOption('CALL');
          await page.getByTestId('permission-record').click();
          await untilSaved('people', buyer, fields, { whatsappConsentScope: scope, whatsappConsentHow: 'CALL', whatsappWithdrawnAt: null });
          assert.equal(await draft(page, client, scope === 'HOME_VALUE' ? 'private' : 'blocked'), version);
        }
        const today = await page.context().newPage();
        tabs.push(today);
        await today.goto(FRONT + '/objects/people');
        await openToday(today);
        await today.getByTestId('nurture-open').click();
        const monthly = today.getByTestId('nurture-row').filter({ hasText: 'Monthly ' + run });
        assert.equal(await draft(today, monthly, 'private'), version);
        await shot(today, 'monthly-home-value');
        const editor = await openArabic(page);
        await editor.getByTestId('permission-withdraw').click();
        await editor.getByTestId('permission-result').getByText('سحب الموافقة', { exact: true }).waitFor();
        const saved = await untilSaved('people', buyer, fields, row => Boolean(row?.whatsappWithdrawnAt));
        assert.ok(saved.inLeadsGroup && saved.onBroadcastList && saved.whatsappConsentScope === 'HOME_VALUE');
        assert.equal(await draft(page, client, 'blocked'), version);
        assert.equal(await draft(today, monthly, 'blocked'), version);
        const owner = editor.getByTestId('nurture-row');
        await owner.getByTestId('nurture-draft').click();
        await owner.getByText(/مفيش موافقة مؤكدة على تحديث أسعار العقارات/).waitFor();
        assert.equal(await owner.getByText(/مسودة خاصة · متبعتتش/).count(), 0);
        await shot(today, 'monthly-withdrawn');
      } finally {
        await Promise.all(tabs.map(tab => tab.close()));
        await cleanup();
      }
    },
  }, {
    name: 'contact-permission',
    async run({ page }) {
      buyer = (await gql(`mutation { createPerson(data: { name: { firstName: "طلب", lastName: "Permission ${run}" },
        buyerStage: QUALIFIED, followUpAt: "${new Date().toISOString()}", inLeadsGroup: true }) { id } }`)).createPerson.id;
      wish = (await gql(`mutation { createWish(data: { name: "Offer ${run}", buyerId: "${buyer}", dealType: SALE, status: ACTIVE }) { id } }`)).createWish.id;
      await untilSaved('opsEvents', `{ subjectId: { eq: "${buyer}" }, eventType: { eq: "crm.person.created" } }`, 'personId', { personId: buyer });
      const query = `{ people(filter: { id: { eq: "${buyer}" } }) { totalCount } }`;
      assert.equal((await graphql(TEST, query)).people.totalCount, 0);
      const restricted = await route('/contact-permission', { action: 'prepare', personId: buyer }, 'outsider');
      assert.equal(restricted.reason, 'restricted');
      assert.ok(!restricted.rows && !restricted.person);
      await open(page);
      await preview(page, 'excluded');
      await page.getByTestId('permission-result').getByText('Missing proof of permission').waitFor();
      const record = page.getByTestId('permission-record');
      assert.ok(await record.isDisabled());
      const scope = page.getByTestId('permission-scope');
      await scope.selectOption('HOME_VALUE');
      await page.getByTestId('permission-method').selectOption('IN_PERSON');
      await record.click();
      await untilSaved('people', buyer, fields, { whatsappConsentScope: 'HOME_VALUE', whatsappConsentHow: 'IN_PERSON' });
      await page.getByTestId('permission-result').getByText('Permission covers a different purpose').waitFor();
      await preview(page, 'excluded');
      await scope.selectOption('SIMILAR_LISTINGS');
      await page.getByTestId('permission-method').selectOption('CALL');
      await page.getByTestId('permission-method').press('Tab');
      assert.ok(await record.evaluate(button => button === document.activeElement));
      await page.keyboard.press('Enter');
      const saved = await untilSaved('people', buyer, fields, {
        whatsappConsentScope: 'SIMILAR_LISTINGS', whatsappConsentHow: 'CALL', whatsappWithdrawnAt: null,
        inLeadsGroup: true, onBroadcastList: false,
      });
      assert.match(saved.whatsappConsentAt, /^\d{4}-\d{2}-\d{2}$/);
      await open(page);
      await preview(page, 'eligible');
      await shot(page, 'permission-granted');
      await page.route('**/s/contact-permission', route => route.fulfill({
        json: { ok: false, reason: 'unavailable', locale: 'en' },
      }), { times: 1 });
      await page.getByTestId('permission-prepare').click();
      await page.getByText(/Permission unavailable/).waitFor();
      assert.equal(await page.getByTestId('permission-eligible').count(), 0);
      await page.getByTestId('permission-refresh').click();
      await page.getByTestId('permission-result').waitFor();
      const dad = await openArabic(page);
      await preview(dad, 'eligible');
      await page.getByTestId('permission-withdraw').click();
      const withdrawn = await untilSaved('people', buyer, fields, row => Boolean(row?.whatsappWithdrawnAt));
      assert.deepEqual(withdrawn, { ...saved, whatsappWithdrawnAt: withdrawn.whatsappWithdrawnAt });
      await preview(dad, 'excluded');
      const panel = dad.getByTestId('contact-permission');
      assert.equal(await panel.evaluate(el => getComputedStyle(el).direction), 'rtl');
      await dad.setViewportSize({ width: 390, height: 844 });
      await dad.locator('.tabler-icon-layout-sidebar-left-collapse').filter({ visible: true }).first().click();
      await dad.waitForFunction(() => document.querySelector('[data-testid="contact-permission"]')?.clientWidth >= 300);
      await preview(dad, 'excluded');
      await panel.scrollIntoViewIfNeeded();
      assert.ok(await panel.evaluate(el => el.clientWidth >= 300 && el.scrollWidth <= el.clientWidth + 1));
      assert.equal(await panel.evaluate(el => getComputedStyle(el).direction), 'rtl');
      await shot(dad, 'permission-withdrawn-ar');
      await open(page);
      await preview(page, 'excluded');
      await page.getByTestId('permission-result').getByText('Permission withdrawn').waitFor();
      assert.equal(await page.getByTestId('permission-record').count(), 0);
      await shot(page, 'permission-withdrawn-en');
    },
  }, { name: 'cleanup-contact-permission', run: cleanup }];
  steps.cleanup = cleanup;
  return steps;
};

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'contact-permission',
  order: 212,
  steps: permissionSteps,
  scope: [
    { glob: '.claude/skills/verify/today.mjs', why: 'opens Today for the second draft check' },
    { glob: src + '/decisions/nurture.ts', why: 'checks permission for every monthly draft' },
    { glob: src + '/front-components/nurture.tsx', why: 'private drafts on Today and Client' },
    { glob: src + '/logic-functions/decisions.logic-function.ts', why: 'signed-in monthly draft route' },
    { glob: '.claude/skills/verify/tabs.mjs', why: 'opens the customer tab' },
    { glob: src + '/front-components/{app-route,serialized-value}.ts', why: 'permission requests and select events' },
    { glob: src + '/jobs/{monthly-target,funnel-rates}.ts', why: 'Cairo dates' },
    { glob: src + '/pulse/new-listings.ts', why: 'signed-in member identity' },
    { glob: src + '/decisions/display.ts', why: 'member lookup dependency' },
    { glob: src + '/front-components/contact-permission.tsx', why: 'buyer permission controls' },
    { glob: src + '/logic-functions/contact-permission.logic-function.ts', why: 'permission reads and changes' },
    { glob: src + '/jobs/contact-permission.ts', why: 'server permission check' },
    { glob: src + '/decisions/contact-permission.ts', why: 'similar listing eligibility' },
    { glob: src + '/fields/person-whatsapp-*.field.ts', why: 'proof and withdrawal' },
  ],
};
