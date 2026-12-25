// Steps for the fee agreed before a viewing (features/fee.md, #69): a booked viewing with no fee % is flagged on
// اليوم and in معاينات من غير عمولة; filling the fee %, its date and the call it was agreed on
// saves (nothing blocks saving without it) and clears both after a reload. Probes carry the run's
// stamp and the last step soft-deletes them. The date is set through the API; the fee % and the call through the page.
import { OURS, workspaceApi } from './api.mjs';
import { expectDecision, expectNoDecision, openToday } from './today.mjs';

const DAY = 86_400_000;
const NO_FEE_VIEW = 'معاينات من غير عمولة';
export const noFeeKey = (viewingId) => `crm.viewing.noFee.${viewingId}`;

export const feeSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = { viewing: `معاينة من غير عمولة تجربة ${run}`, call: `مكالمة العمولة تجربة ${run}` };
  const ids = { viewing: null, call: null };
  const { graphql, metadata, untilSaved, removeEventsAbout, queueKeys } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);

  const recordField = (page, field) => page.locator(`[id^="fields-"][id$="-${field}"]`).first();
  // Twenty mounts a field's editor on hover, so a click lands only after the pointer has rested on it (brokers.mjs).
  const clickRecordField = async (page, field) => {
    const target = recordField(page, field);
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.waitForTimeout(300);
    await page.mouse.click(box.x + 40, box.y + box.height / 2);
  };
  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const openNoFeeView = async (page) => {
    const view = (await metadata(OURS, '{ getViews { id name } }')).getViews.find((v) => v.name === NO_FEE_VIEW);
    if (!view) throw new Error(`no view named ${NO_FEE_VIEW}: is the app installed?`);
    await page.goto(`${FRONT}/objects/viewings?viewId=${view.id}`);
    await page.getByText('Viewings without commission', { exact: true }).first().waitFor();
  };

  // Soft-deletes the probes (Twenty's own delete) and their events; safe to run twice or with nothing made, so a
  // failed run's cleanup (verify.mjs) leaves no flagged viewing on اليوم.
  const removeProbes = async () => {
    const remove = async (plural, singular, name) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: { name: { eq: ${JSON.stringify(name)} } }) { edges { node { id } } } }`);
      const targets = found.edges.map((e) => e.node.id);
      if (targets.length) await gql(`mutation { delete${singular}(filter: { id: { in: ${JSON.stringify(targets)} } }) { id } }`);
      return targets;
    };
    await removeEventsAbout([...(await remove('viewings', 'Viewings', probe.viewing)), ...(await remove('calls', 'Calls', probe.call))]);
  };

  const steps = [
    {
      // A viewing booked for tomorrow with no fee: saved as is, then flagged on اليوم and in the view.
      name: 'fee-missing-flagged',
      async run({ page }) {
        const { people } = await gql('{ people(filter: { name: { firstName: { eq: "هالة" } } }, first: 1) { edges { node { id } } } }');
        const buyerId = people.edges[0]?.node.id;
        if (!buyerId) throw new Error('the sample buyer هالة is missing: run alameen/dev/seed.mjs');
        ({ createCall: { id: ids.call } } = await gql(`mutation { createCall(data: { name: ${JSON.stringify(probe.call)}, personId: "${buyerId}",
          calledAt: "${new Date(run - DAY).toISOString()}", channel: PHONE, outcome: INTERESTED }) { id } }`));
        ({ createViewing: { id: ids.viewing } } = await gql(`mutation { createViewing(data: { name: ${JSON.stringify(probe.viewing)}, buyerId: "${buyerId}",
          startsAt: "${new Date(run + DAY).toISOString()}", status: BOOKED, mode: IN_PERSON }) { id } }`));
        await openToday(page);
        await expectDecision(page, noFeeKey(ids.viewing), 'the booked viewing with no fee on اليوم');
        await expectText(page, 'No commission agreed', 'the decision chip for a missing commission agreement');
        await shot(page, 'fee-missing-today');
        await openNoFeeView(page);
        await expectText(page, probe.viewing, `the viewing in ${NO_FEE_VIEW}`);
        await shot(page, 'fee-missing-view');
      },
    },
    {
      // The fee %, its date and the call, filled on the viewing's page: saved, shown after a reload, flag gone.
      name: 'fee-agreed-clears-flag',
      async run({ page }) {
        await page.goto(`${FRONT}/object/viewing/${ids.viewing}`);
        await recordField(page, 'feePercent').waitFor();
        await clickRecordField(page, 'feePercent');
        await page.keyboard.type('1.5');
        await page.keyboard.press('Enter');
        await untilSaved('viewings', ids.viewing, 'feePercent', { feePercent: 1.5 });
        await gql(`mutation { updateViewing(id: "${ids.viewing}", data: { feeAgreedAt: "${new Date(run - DAY).toISOString()}" }) { id } }`);
        await page.reload();
        await page.locator('[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-feeCall:"]').first().click();
        await page.keyboard.type(probe.call);
        await page.getByRole('listbox').getByText(probe.call, { exact: true }).click();
        await untilSaved('viewings', ids.viewing, 'feePercent feeAgreedAt feeCallId', (v) => v?.feePercent === 1.5 && v.feeAgreedAt !== null && v.feeCallId === ids.call);
        await page.reload();
        await expectText(page, probe.call, 'the fee call card shows the call after a reload');
        const shown = await recordField(page, 'feePercent').innerText();
        if (!shown.includes('1.5')) throw new Error(`the fee % shows "${shown}" after a reload, expected 1.5`);
        await shot(page, 'fee-agreed-viewing');
        await openToday(page);
        await expectNoDecision(page, noFeeKey(ids.viewing), 'a viewing with its fee agreed', queueKeys);
        await openNoFeeView(page);
        if (await page.getByText(probe.viewing, { exact: true }).count()) throw new Error(`${NO_FEE_VIEW} still lists the viewing after its fee was agreed`);
        await shot(page, 'fee-agreed-view');
      },
    },
    {
      name: 'cleanup-fee',
      async run() {
        await removeProbes();
        const left = (await gql(`{ viewings(filter: { name: { eq: ${JSON.stringify(probe.viewing)} } }) { totalCount } }`)).viewings.totalCount;
        if (left) throw new Error(`${left} probe viewing(s) still live after cleanup`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'fee', order: 110, steps: feeSteps };
