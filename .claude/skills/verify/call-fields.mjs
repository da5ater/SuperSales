// Steps for the call template's fields (#59, features/call-fields.md): on a call's page, seller or buyer, where the
// lead came from, length, commitment 1-10, magic statement heard and recording consent, saved and shown after a
// reload and listed on كل المكالمات; and the funnel version typed on a lead's العميل tab and on a deal's page.
// Probes: one person, one call, one deal. Every probe name is unique per run and the last step soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const CALL_FIELDS = 'branch leadSource durationMinutes commitment magicStatementHeard recordingConsent';

export const callFieldsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const lead = { first: 'مكالمة قالب', last: `تجربة ${run}` };
  const probe = { call: `مكالمة قالب تجربة ${run}`, deal: `صفقة فانل تجربة ${run}`, funnel: `فانل-${run}` };
  const ids = { lead: null, call: null, deal: null };
  const { graphql, untilSaved, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);

  const recordField = (page, name) => page.locator(`[id^="fields-"][id$="-${name}"]`).filter({ visible: true }).first();
  // In Arabic RTL a field's value sits at the right end of its box, so click near the box's start.
  const clickRecordField = async (page, name) => {
    const field = recordField(page, name);
    await field.waitFor();
    await field.scrollIntoViewIfNeeded();
    const box = await field.boundingBox();
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.waitForTimeout(300);
    await page.mouse.click(box.x + 40, box.y + box.height / 2);
  };
  const chooseOnRecord = async (page, name, option) => {
    await clickRecordField(page, name);
    await page.getByRole('listbox').getByText(option, { exact: true }).click();
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
  };
  const typeOnRecord = async (page, name, text) => {
    await clickRecordField(page, name);
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  };
  // A field renders its label first and its value a moment later, so wait for the value, as a whole word.
  const expectRecordField = async (page, name, shown) => {
    const field = recordField(page, name);
    let text = '';
    for (const end = Date.now() + 15000; Date.now() < end; await page.waitForTimeout(250)) {
      text = (await field.innerText()).trim();
      if (text.split(/\s+/).includes(shown)) return;
    }
    throw new Error(`the ${name} field shows "${text}" after a reload, expected ${shown}`);
  };
  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };

  const removeProbes = async () => {
    const remove = async (plural, Plural, filter) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: { ${filter}, ${ANY_STATE} }) { edges { node { id deletedAt } } } }`);
      const live = found.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id);
      if (live.length) await gql(`mutation { delete${Plural}(filter: { id: { in: ${JSON.stringify(live)} } }) { id } }`);
      return found.edges.map((e) => e.node.id);
    };
    const touched = [
      ...(await remove('calls', 'Calls', `name: { eq: ${JSON.stringify(probe.call)} }`)),
      ...(await remove('deals', 'Deals', `name: { eq: ${JSON.stringify(probe.deal)} }`)),
      ...(await remove('people', 'People', `name: { firstName: { eq: ${JSON.stringify(lead.first)} }, lastName: { eq: ${JSON.stringify(lead.last)} } }`)),
    ];
    await removeEventsAbout(touched);
  };

  const steps = [
    {
      // A new call starts with none of the template's fields set (the magic statement unticked); each is set on
      // the call's page, the API reads them all, the page shows them after a reload and كل المكالمات lists them.
      name: 'call-template-fields',
      async run({ page }) {
        ids.lead = (await gql(`mutation { createPerson(data: { name: { firstName: ${JSON.stringify(lead.first)}, lastName: ${JSON.stringify(lead.last)} },
          buyerStage: CALL }) { id } }`)).createPerson.id;
        ids.call = (await gql(`mutation { createCall(data: { name: ${JSON.stringify(probe.call)}, personId: "${ids.lead}",
          calledAt: "${new Date().toISOString()}" }) { id ${CALL_FIELDS} } }`)).createCall.id;
        const fresh = (await gql(`{ calls(filter: { id: { eq: "${ids.call}" } }) { edges { node { ${CALL_FIELDS} } } } }`)).calls.edges[0].node;
        const empty = { branch: null, leadSource: null, durationMinutes: null, commitment: null, magicStatementHeard: false, recordingConsent: null };
        if (JSON.stringify(fresh) !== JSON.stringify(empty)) throw new Error(`a new call starts with ${JSON.stringify(fresh)}, expected ${JSON.stringify(empty)}`);

        await page.goto(`${FRONT}/object/call/${ids.call}`);
        await chooseOnRecord(page, 'branch', 'مشتري');
        await chooseOnRecord(page, 'leadSource', 'إعلان');
        await chooseOnRecord(page, 'commitment', '٨');
        await chooseOnRecord(page, 'recordingConsent', 'وافق');
        await typeOnRecord(page, 'durationMinutes', '12');
        await clickRecordField(page, 'magicStatementHeard');
        await untilSaved('calls', ids.call, CALL_FIELDS,
          { branch: 'BUYER', leadSource: 'AD', durationMinutes: 12, commitment: 'SCORE_8', magicStatementHeard: true, recordingConsent: 'YES' });

        await page.reload();
        for (const [name, shown] of [['branch', 'مشتري'], ['leadSource', 'إعلان'], ['commitment', '٨'], ['recordingConsent', 'وافق'], ['durationMinutes', '12']]) {
          await recordField(page, name).waitFor();
          await expectRecordField(page, name, shown);
        }
        await shot(page, 'call-template-fields');

        // Newest call first, so the probe is on the first page. Twenty's table rows are divs keyed by record id.
        await page.goto(`${FRONT}/objects/calls`);
        const row = page.locator(`[data-selectable-id="${ids.call}"]`).first();
        try { await row.waitFor({ timeout: 15000 }); }
        catch { throw new Error('the probe call is not on كل المكالمات'); }
        for (const shown of ['مشتري', 'إعلان', '٨', 'وافق']) {
          try { await row.getByText(shown, { exact: true }).first().waitFor({ timeout: 10000 }); }
          catch { throw new Error(`the probe call's row on كل المكالمات has no ${shown}`); }
        }
      },
    },
    {
      // نسخة الفانل typed on the lead's العميل tab and on a deal's page is saved and shown after a reload.
      name: 'funnel-version-lead-deal',
      async run({ page }) {
        await page.goto(`${FRONT}/object/person/${ids.lead}`);
        await page.locator('a[data-testid^="tab-"]', { hasText: 'العميل' }).first().click();
        await expectText(page, 'بيانات العميل', 'the العميل tab');
        await typeOnRecord(page, 'funnelVersion', probe.funnel);
        await untilSaved('people', ids.lead, 'funnelVersion', { funnelVersion: probe.funnel });
        await page.reload();
        await page.locator('a[data-testid^="tab-"]', { hasText: 'العميل' }).first().click();
        await recordField(page, 'funnelVersion').waitFor();
        await expectRecordField(page, 'funnelVersion', probe.funnel);
        await shot(page, 'funnel-version-lead');

        ids.deal = (await gql(`mutation { createDeal(data: { name: ${JSON.stringify(probe.deal)}, buyerId: "${ids.lead}" }) { id } }`)).createDeal.id;
        await page.goto(`${FRONT}/object/deal/${ids.deal}`);
        await typeOnRecord(page, 'funnelVersion', probe.funnel);
        await untilSaved('deals', ids.deal, 'funnelVersion', { funnelVersion: probe.funnel });
        await page.reload();
        await recordField(page, 'funnelVersion').waitFor();
        await expectRecordField(page, 'funnelVersion', probe.funnel);
        await shot(page, 'funnel-version-deal');
      },
    },
    {
      name: 'cleanup-call-fields',
      async run() {
        await removeProbes();
        const left = await gql(`{ calls(filter: { name: { eq: ${JSON.stringify(probe.call)} } }) { totalCount } }`);
        if (left.calls.totalCount) throw new Error('the probe call is still live after cleanup');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

const SRC = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'call-fields',
  order: 230,
  steps: callFieldsSteps,
  scope: [
    { glob: `${SRC}/fields/{call-branch,call-lead-source,call-duration-minutes,call-recording-consent,call-commitment,call-magic-statement-heard,person-funnel-version,deal-funnel-version}.field.ts`, why: 'the call template fields' },
    { glob: `${SRC}/fields/person-lead-source.field.ts`, why: "the call's جه منين copies its options" },
    { glob: `${SRC}/objects/{call,deal}.object.ts`, why: 'its steps make a call and a deal' },
    { glob: `${SRC}/jobs/deal-money.ts`, why: 'the deal object takes its collection options' },
    { glob: `${SRC}/views/{calls,call-fields,person-lead-fields,deal-fields}.view.ts`, why: 'the views that show the fields' },
  ],
};
