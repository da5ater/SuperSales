// Steps for offer variables (features/variables.md): a Variable made with New and put under test, the variable
// added as live on a Deal and on a Call from their المتغيرات tabs, and the Variable page counting its deals and
// calls. Every probe name is unique per run and the last step soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';

export const variablesSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = {
    variable: `متغير تجربة ${run}`,
    deal: `صفقة متغير تجربة ${run}`,
    otherDeal: `صفقة متغير تانية تجربة ${run}`,
    call: `مكالمة متغير تجربة ${run}`,
    dealNote: `ملاحظة صفقة تجربة ${run}`,
    callNote: `ملاحظة مكالمة تجربة ${run}`,
  };
  const ids = { variable: null, deal: null, otherDeal: null, call: null };
  const { graphql, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);

  const idByName = async (plural, name) =>
    (await gql(`{ ${plural}(filter: { name: { eq: ${JSON.stringify(name)} } }) { edges { node { id } } } }`))[plural].edges[0]?.node.id ?? null;
  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const sidePanelField = (page, name) => page.locator(`[id*="side-panel"][id$="-${name}"]`).first();
  // Twenty mounts a field's editor on hover, so a click lands only after the pointer has rested on it.
  const choose = async (page, name, option) => {
    const field = sidePanelField(page, name);
    await field.scrollIntoViewIfNeeded();
    const box = await field.boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.waitForTimeout(300);
    await page.mouse.click(box.x + 20, box.y + box.height / 2);
    await page.getByRole('listbox').getByText(option, { exact: true }).click();
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
  };
  // A record tab by its link (the URL hash picks the tab); the sidebar has an item of the same name.
  const openTab = async (page, title) => {
    await page.locator('a[data-testid^="tab-"]', { hasText: title }).first().click();
  };
  const openRecord = async (page, object, id, check) => {
    await page.goto(`${FRONT}/object/${object}/${id}`);
    await page.reload(); // every value is read back from the server
    await expectText(page, check, `the ${object} page after a reload`);
  };
  // Add New on a record page's المتغيرات tab: the row is made for this record, the note typed into its title,
  // then the variable picked on its المتغير card in the side panel.
  const addVariable = async (page, note) => {
    await openTab(page, 'المتغيرات');
    const add = page.getByText('Add New', { exact: true }).filter({ visible: true }).last();
    await add.waitFor();
    const box = await add.boundingBox();
    await page.mouse.click(box.x + 10, box.y + box.height / 2);
    await page.getByPlaceholder('ملاحظة').waitFor();
    await page.keyboard.type(note);
    await page.keyboard.press('Enter');
    await expectText(page, note, 'the new row in its side panel');
    await page.locator('[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-variable-side-panel:"]').first().click();
    await page.keyboard.type(probe.variable);
    await page.getByRole('listbox').getByText(probe.variable, { exact: true }).click();
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Close side panel' }).click();
  };
  // The row the tab made, as the server has it: linked to this record and to the probe variable.
  const expectRow = async (plural, side, recordId, note) => {
    const { [plural]: rows } = await gql(`{ ${plural}(filter: { name: { eq: ${JSON.stringify(note)} } }) { edges { node { ${side}Id variableId } } } }`);
    const row = rows.edges[0]?.node;
    if (row?.[`${side}Id`] !== recordId || row.variableId !== ids.variable) throw new Error(`the server has the ${side}'s row as ${JSON.stringify(row)}`);
  };
  // The footer of a table tab reads "Count all <n>".
  const expectCount = async (page, n, what) => {
    const footer = page.getByText('Count all', { exact: true }).filter({ visible: true }).first().locator('xpath=..');
    try { await footer.getByText(String(n), { exact: true }).waitFor({ timeout: 15000 }); }
    catch { throw new Error(`${what}: the footer reads "${await footer.innerText().catch(() => '(none)')}", expected Count all ${n}`); }
  };

  // Soft-deletes the probes, their variable rows and their events through the API; safe to run twice or with
  // nothing created.
  const removeProbes = async () => {
    const remove = async (plural, Plural, filter) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: { ${filter}, ${ANY_STATE} }) { edges { node { id deletedAt } } } }`);
      const live = found.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id);
      if (live.length) await gql(`mutation { delete${Plural}(filter: { id: { in: ${JSON.stringify(live)} } }) { id } }`);
      return found.edges.map((e) => e.node.id);
    };
    const named = (names) => `name: { in: ${JSON.stringify(names)} }`;
    const variables = await remove('variables', 'Variables', named([probe.variable]));
    // By note too: a run that failed before the variable was picked leaves a row with a note and no variable.
    const notes = named([probe.dealNote, probe.callNote]);
    const ofProbe = variables.length ? `or: [{ ${notes} }, { variableId: { in: ${JSON.stringify(variables)} } }]` : notes;
    const touched = [
      ...(await remove('dealVariables', 'DealVariables', ofProbe)),
      ...(await remove('callVariables', 'CallVariables', ofProbe)),
      ...variables,
      ...(await remove('deals', 'Deals', named([probe.deal, probe.otherDeal]))),
      ...(await remove('calls', 'Calls', named([probe.call]))),
    ];
    await removeEventsAbout(touched);
  };

  const steps = [
    {
      // New on المتغيرات saves an empty variable as an idea; it is named, then put under test in the side panel.
      name: 'variables-create',
      async run({ page }) {
        await page.goto(FRONT);
        await page.getByText('المتغيرات', { exact: true }).first().click();
        await page.waitForURL(/\/objects\/variables/);
        const created = page.waitForResponse((r) => r.url().endsWith('/graphql') && /"operationName":"CreateOne/.test(r.request().postData() ?? ''));
        await page.getByRole('button', { name: 'Create new متغير' }).click();
        await created;
        await page.getByPlaceholder('المتغير').waitFor();
        await page.keyboard.type(probe.variable);
        await page.keyboard.press('Enter');
        await expectText(page, probe.variable, 'the new variable in its side panel');
        ids.variable = await idByName('variables', probe.variable);
        if (!ids.variable) throw new Error(`the server has no variable named ${probe.variable}`);
        await choose(page, 'status', 'بنجربه');
        await page.getByRole('button', { name: 'Close side panel' }).click();
        const { variables } = await gql(`{ variables(filter: { id: { eq: "${ids.variable}" } }) { edges { node { status } } } }`);
        if (variables.edges[0]?.node.status !== 'TESTING') throw new Error(`the server has the variable as ${JSON.stringify(variables.edges[0]?.node)}`);
        await openRecord(page, 'variable', ids.variable, 'نثبته لو');
        await expectText(page, 'بنجربه', 'the variable page reads بنجربه after a reload');
        await shot(page, 'variables-create');
      },
    },
    {
      // Add New on the deal's المتغيرات tab makes a row of this deal; after a reload the tab lists the variable.
      name: 'variables-on-deal',
      async run({ page }) {
        ({ createDeal: { id: ids.deal } } = await gql(`mutation { createDeal(data: { name: ${JSON.stringify(probe.deal)} }) { id } }`));
        await openRecord(page, 'deal', ids.deal, 'جانب المشتري');
        await addVariable(page, probe.dealNote);
        await expectRow('dealVariables', 'deal', ids.deal, probe.dealNote);
        await openRecord(page, 'deal', ids.deal, 'جانب المشتري');
        await openTab(page, 'المتغيرات');
        await expectText(page, probe.variable, "the deal's المتغيرات tab lists the variable after a reload");
        await expectCount(page, 1, "the deal's المتغيرات tab");
        await shot(page, 'variables-on-deal');
      },
    },
    {
      name: 'variables-on-call',
      async run({ page }) {
        ({ createCall: { id: ids.call } } = await gql(`mutation { createCall(data: { name: ${JSON.stringify(probe.call)} }) { id } }`));
        await openRecord(page, 'call', ids.call, 'وقت المكالمة');
        await addVariable(page, probe.callNote);
        await expectRow('callVariables', 'call', ids.call, probe.callNote);
        await openRecord(page, 'call', ids.call, 'وقت المكالمة');
        await openTab(page, 'المتغيرات');
        await expectText(page, probe.variable, "the call's المتغيرات tab lists the variable after a reload");
        await shot(page, 'variables-on-call');
      },
    },
    {
      // A second deal ran the variable too: its page counts 2 deals and 1 call, as the API counts its rows.
      name: 'variables-count',
      async run({ page }) {
        ({ createDeal: { id: ids.otherDeal } } = await gql(`mutation { createDeal(data: { name: ${JSON.stringify(probe.otherDeal)} }) { id } }`));
        await gql(`mutation { createDealVariable(data: { dealId: "${ids.otherDeal}", variableId: "${ids.variable}" }) { id } }`);
        const { dealVariables, callVariables } = await gql(`{ dealVariables(filter: { variableId: { eq: "${ids.variable}" } }) { totalCount }
          callVariables(filter: { variableId: { eq: "${ids.variable}" } }) { totalCount } }`);
        if (dealVariables.totalCount !== 2 || callVariables.totalCount !== 1) {
          throw new Error(`the API counts ${dealVariables.totalCount} deals and ${callVariables.totalCount} calls for the variable, expected 2 and 1`);
        }
        await openRecord(page, 'variable', ids.variable, 'نثبته لو');
        await openTab(page, 'الصفقات');
        await expectText(page, probe.otherDeal, 'the variable page lists the second deal');
        await expectCount(page, 2, 'the variable page, الصفقات');
        await shot(page, 'variables-count');
        await openTab(page, 'المكالمات');
        await expectText(page, probe.call, 'the variable page lists the call');
        await expectCount(page, 1, 'the variable page, المكالمات');
      },
    },
    {
      // Twenty's trash does not cascade: a trashed deal keeps its variable row, so the variable-rows job hides the
      // row and the page counts 1 deal; restoring the deal shows it again. A second run writes nothing.
      name: 'variables-trashed-deal',
      async run({ page }) {
        const variableRows = async () => {
          const summary = await runJob('variable-rows');
          if (summary?.written?.dealRows === undefined) throw new Error(`variable-rows returned ${JSON.stringify(summary)}`);
          return summary.written;
        };
        await variableRows();
        await gql(`mutation { deleteDeal(id: "${ids.otherDeal}") { id } }`);
        const hidden = await variableRows();
        if (hidden.dealRows !== 1) throw new Error(`after trashing a deal variable-rows wrote ${hidden.dealRows} deal rows, expected 1`);
        await openRecord(page, 'variable', ids.variable, 'نثبته لو');
        await openTab(page, 'الصفقات');
        await expectText(page, probe.deal, 'the variable page still lists the live deal');
        await expectCount(page, 1, 'the variable page with one of its deals in the trash');
        if (await page.getByText(probe.otherDeal, { exact: true }).count()) throw new Error('the variable page lists the trashed deal');
        await shot(page, 'variables-trashed-deal');

        await gql(`mutation { restoreDeal(id: "${ids.otherDeal}") { id } }`);
        const shown = await variableRows();
        if (shown.dealRows !== 1) throw new Error(`after restoring the deal variable-rows wrote ${shown.dealRows} deal rows, expected 1`);
        const again = await variableRows();
        if (again.dealRows || again.callRows) throw new Error(`a second variable-rows run wrote ${JSON.stringify(again)}; it must write none`);
        await openRecord(page, 'variable', ids.variable, 'نثبته لو');
        await openTab(page, 'الصفقات');
        await expectCount(page, 2, 'the variable page after the deal was restored');
      },
    },
    {
      name: 'cleanup-variables',
      async run() {
        await removeProbes();
        const left = (await gql(`{ variables(filter: { name: { eq: ${JSON.stringify(probe.variable)} } }) { totalCount } }`)).variables.totalCount;
        if (left) throw new Error(`${left} probe variable(s) still live after cleanup`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};
