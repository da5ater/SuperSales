// Steps for "make it ours" (features/make-it-ours.md): the menu in Mohamed's order, Opportunity off,
// Companies shown as Offices with only our fields, the اليوم page with its calls due, and call tasks
// assigned per CALL_ASSIGNEE_EMAIL, and a second make-it-ours run that writes nothing. Every probe name is
// unique per run; the last step soft-deletes them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, workspaceApi } from './api.mjs';

// The workspace menu, top to bottom, as make-it-ours and the app's menu items leave it.
const MENU = ['اليوم', 'الأحداث', 'العقارات', 'العروض', 'الطلبات', 'الناس', 'المكالمات', 'المكاتب', 'المهام', 'المناطق', 'الظهورات', 'Dashboards'];
const MENU_GONE = ['Opportunities', 'Companies', 'People', 'Tasks', 'Notes', 'Workflows'];
// The offices table: our columns, and none of Twenty's sales fields.
const OFFICE_COLUMNS = ['الاسم', 'النوع', 'المنطقة', 'العلاقة', 'التليفونات', 'صفحة الفيسبوك', 'ظهورات شفناها', 'السماسرة'];
const OFFICE_GONE = ['Employees', 'Domain', 'ARR', 'Opportunities', 'Account Owner'];
// Two of the workspace's members (alameen/dev/accounts.json): call tasks go to Dad, as in the dev workspace.
const { ours: ACCOUNTS } = JSON.parse(readFileSync(new URL('../../../alameen/dev/accounts.json', import.meta.url), 'utf8'));
const ASSIGNEE = ACCOUNTS.dad.email;
const OTHER_MEMBER = ACCOUNTS.owner.email;

export const makeItOursSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = {
    office: `مكتب تجربة ${run}`,
    // Last confirmed 31 days ago: the freshness job gives it a call task due now.
    listing: `عرض اليوم تجربة ${run}`,
    // A call task due tomorrow: not due, so not on اليوم.
    futureTask: `مكالمة بكرة تجربة ${run}`,
  };
  const callTitle = `اتصل بالمالك وأكد العرض: ${probe.listing}`;
  const { graphql, metadata, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });

  const ids = async (plural, field, value) =>
    (await graphql(OURS, `{ ${plural}(filter: { ${field}: { eq: ${JSON.stringify(value)} } }) { edges { node { id } } } }`))[plural].edges.map(
      (e) => e.node.id,
    );
  const callTask = async () => {
    const { tasks } = await graphql(OURS, `{ tasks(filter: { title: { eq: ${JSON.stringify(callTitle)} } }) {
      edges { node { id taskKind assignee { userEmail } } } } }`);
    if (tasks.edges.length !== 1) throw new Error(`expected one call task "${callTitle}", found ${tasks.edges.length}`);
    return tasks.edges[0].node;
  };
  const memberId = async (email) => (await ids('workspaceMembers', 'userEmail', email))[0];
  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const expectNoText = async (page, texts, where) => {
    for (const text of texts) {
      if (await page.getByText(text, { exact: true }).filter({ visible: true }).count()) throw new Error(`${where} shows "${text}"`);
    }
  };
  // Waits until the calls-due table on اليوم shows exactly the calls the server has due (open, due by the
  // end of today, local time), so a row missing from the page is missing from the server's answer. اليوم has
  // other sections (matches, follow-ups), so only rows of those tasks count.
  const callsDueLoaded = async (page) => {
    const endOfToday = new Date();
    endOfToday.setHours(24, 0, 0, 0);
    const due = [];
    for (let after = null, more = true; more; ) {
      const { tasks } = await graphql(OURS, `query($after: String) { tasks(first: 200, after: $after, filter: { taskKind: { in: [OWNER_CALL, OWNER_ESCALATION] },
        status: { in: [TODO, IN_PROGRESS] }, dueAt: { lt: "${endOfToday.toISOString()}" } }) { edges { node { id } } pageInfo { hasNextPage endCursor } } }`, { after });
      due.push(...tasks.edges.map((e) => e.node.id));
      [after, more] = [tasks.pageInfo.endCursor, tasks.pageInfo.hasNextPage];
    }
    // Runs in the page, so it carries everything it needs.
    const taskRows = ([n, ids]) => {
      const shown = [...document.querySelectorAll('[data-testid^="row-id-"]')].filter((r) => ids.includes(r.dataset.testid.slice('row-id-'.length))).length;
      return n === null ? shown : shown === n;
    };
    try { await page.waitForFunction(taskRows, [due.length, due], { timeout: 15000 }); }
    catch { throw new Error(`اليوم shows ${await page.evaluate(taskRows, [null, due])} call rows, the server has ${due.length} calls due`); }
  };
  // The workspace menu items, top to bottom, as the sidebar draws them.
  const sidebar = (page) =>
    page.evaluate(() =>
      [...document.querySelectorAll('a[href^="/"]')]
        .filter((a) => { const r = a.getBoundingClientRect(); return r.width > 0 && r.x < 220; })
        // A view item reads "<view> · <object>" (المكاتب · مكتب).
        .map((a) => a.innerText.split('·')[0].trim()),
    );
  const appId = async () => (await metadata(OURS, '{ findManyApplications { id name } }')).findManyApplications.find((a) => a.name === 'عقارات الأمين').id;
  const callAssigneeEmail = async () =>
    (await metadata(OURS, `{ findOneApplication(id: "${await appId()}") { applicationVariables { key value } } }`))
      .findOneApplication.applicationVariables.find((v) => v.key === 'CALL_ASSIGNEE_EMAIL')?.value ?? '';
  const setCallAssignee = async (email) => {
    await metadata(OURS, `mutation($key: String!, $value: String!, $app: UUID!) {
      updateOneApplicationVariable(key: $key, value: $value, applicationId: $app) }`, { key: 'CALL_ASSIGNEE_EMAIL', value: email, app: await appId() });
  };
  // CALL_ASSIGNEE_EMAIL as it was before today-calls-due set it; undefined once put back.
  let assigneeBefore;
  const restoreCallAssignee = async () => {
    if (assigneeBefore === undefined) return;
    await setCallAssignee(assigneeBefore);
    const now = await callAssigneeEmail();
    if (now !== assigneeBefore) throw new Error(`CALL_ASSIGNEE_EMAIL reads "${now}" after restoring it to "${assigneeBefore}"`);
    assigneeBefore = undefined;
    return now;
  };
  const setAssignee = (taskId, memberId) => graphql(OURS, `mutation { updateTask(id: "${taskId}", data: { assigneeId: ${memberId ? `"${memberId}"` : 'null'} }) { id } }`);
  const removeProbes = async () => {
    for (const title of [callTitle, probe.futureTask]) {
      for (const id of await ids('tasks', 'title', title)) await graphql(OURS, `mutation { deleteTask(id: "${id}") { id } }`);
    }
    const listings = await ids('listings', 'name', probe.listing);
    for (const id of listings) await graphql(OURS, `mutation { deleteListing(id: "${id}") { id } }`);
    // The probe listing's created and unconfirmed events (B17) leave الأحداث with it.
    await removeEventsAbout(listings);
    for (const id of await ids('companies', 'name', probe.office)) await graphql(OURS, `mutation { deleteCompany(id: "${id}") { id } }`);
  };

  const steps = [
    {
      name: 'sidebar-order',
      async run({ page }) {
        await page.goto(FRONT);
        await page.reload();
        await expectText(page, MENU[0], 'the sidebar after a reload');
        const items = await sidebar(page);
        const got = items.slice(0, MENU.length);
        if (JSON.stringify(got) !== JSON.stringify(MENU)) throw new Error(`the menu reads ${JSON.stringify(items)}, expected it to start ${JSON.stringify(MENU)}`);
        const gone = items.filter((i) => MENU_GONE.includes(i));
        if (gone.length) throw new Error(`the menu still has ${gone.join(', ')}`);
        console.log(`     menu: ${items.join(' · ')}`);
        await shot(page, 'sidebar-order');
      },
    },
    {
      // Opportunity is off (metadata), its rows are kept (Twenty's sample opportunities, in the trash since
      // make-it-ours moved them there), and an office page shows no Opportunities card.
      name: 'no-opportunities',
      async run({ page }) {
        const { objects } = await metadata(OURS, '{ objects(paging: { first: 1000 }, filter: {}) { edges { node { nameSingular isActive } } } }');
        const opportunity = objects.edges.find((e) => e.node.nameSingular === 'opportunity')?.node;
        if (!opportunity || opportunity.isActive) throw new Error(`Opportunity is ${opportunity ? 'still active' : 'missing'}`);
        const { opportunities: live } = await graphql(OURS, '{ opportunities { totalCount } }');
        const { opportunities: trashed } = await graphql(OURS, '{ opportunities(filter: { deletedAt: { is: NOT_NULL } }) { totalCount } }');
        if (!trashed.totalCount) throw new Error('the opportunity rows are gone: turning the object off must keep them');
        console.log(`     Opportunity inactive, ${live.totalCount} live and ${trashed.totalCount} in the trash, kept`);
        const [company] = (await graphql(OURS, '{ companies(first: 1, orderBy: { name: AscNullsLast }) { edges { node { id name } } } }')).companies.edges;
        await page.goto(`${FRONT}/object/company/${company.node.id}`);
        await page.reload();
        await expectText(page, company.node.name, 'an office record page after a reload');
        await expectText(page, 'العلاقة', 'the office tab with the relationship field');
        await expectNoText(page, OFFICE_GONE, 'the office record page');
        await shot(page, 'no-opportunities');
      },
    },
    {
      name: 'offices-fields',
      async run({ page }) {
        // The workspace menu item opens the app's offices view; it reads "المكاتب · مكتب", as Twenty labels a
        // view item. (The "Opened" list links Twenty's own "All المكاتب" view, which still has Account Owner:
        // an app cannot edit Twenty's views.)
        await page.locator('a[href^="/objects/companies?viewId="]').filter({ hasText: '·' }).first().click();
        await page.waitForURL(/\/objects\/companies\?viewId=/);
        await page.reload();
        for (const column of OFFICE_COLUMNS) await expectText(page, column, `the offices table shows the ${column} column`);
        await expectNoText(page, OFFICE_GONE, 'the offices table');
        // A partner developer office, read back through the server after a reload.
        const { createCompany } = await graphql(OURS, `mutation { createCompany(data: { name: ${JSON.stringify(probe.office)},
          officeType: DEVELOPER, relationship: PARTNER }) { id } }`);
        await page.goto(`${FRONT}/object/company/${createCompany.id}`);
        await page.reload();
        await expectText(page, probe.office, 'the probe office page after a reload');
        await expectText(page, 'شريك', 'relationship شريك on the probe office');
        await expectText(page, 'مطور', 'type مطور on the probe office');
        await shot(page, 'offices-fields');
      },
    },
    {
      // A stale listing gets its call task from the job; the task is due, so it heads اليوم. A call due
      // tomorrow does not show.
      name: 'today-calls-due',
      async run({ page }) {
        assigneeBefore ??= await callAssigneeEmail();
        await setCallAssignee(ASSIGNEE);
        await graphql(OURS, `mutation { createListing(data: { name: ${JSON.stringify(probe.listing)}, dealType: SALE, status: AVAILABLE,
          lastConfirmedAt: "${new Date(Date.now() - 31 * 86400000).toISOString()}" }) { id } }`);
        await graphql(OURS, `mutation { createTask(data: { title: ${JSON.stringify(probe.futureTask)}, taskKind: OWNER_CALL, status: TODO,
          dueAt: "${new Date(Date.now() + 86400000).toISOString()}" }) { id } }`);
        await runJob('listing-freshness');
        await page.getByText('اليوم', { exact: true }).first().click();
        await page.waitForURL(/\/page\/[0-9a-f-]{36}/);
        await page.reload();
        await expectText(page, 'مكالمات مستحقة', 'the calls-due section after a reload');
        await expectText(page, callTitle, 'the probe listing call task on اليوم');
        // The page has loaded its rows (the line above), so an absent row is absent.
        await expectNoText(page, [probe.futureTask], 'اليوم (a call due tomorrow)');
        console.log(`     اليوم is ${new URL(page.url()).pathname}`);
        await shot(page, 'today-calls-due');
      },
    },
    {
      // CALL_ASSIGNEE_EMAIL fills an empty assignee, on a new task and on an existing one, and never
      // overwrites one a person set. Then CALL_ASSIGNEE_EMAIL goes back to what it was.
      name: 'call-assignee',
      async run() {
        const task = await callTask();
        if (task.assignee?.userEmail !== ASSIGNEE) throw new Error(`the call task is assigned to ${task.assignee?.userEmail ?? 'nobody'}, expected ${ASSIGNEE}`);
        await setAssignee(task.id, null);
        await runJob('listing-freshness');
        const refilled = await callTask();
        if (refilled.assignee?.userEmail !== ASSIGNEE) throw new Error(`a cleared assignee reads ${refilled.assignee?.userEmail ?? 'nobody'} after the job, expected ${ASSIGNEE}`);
        await setAssignee(task.id, await memberId(OTHER_MEMBER));
        await runJob('listing-freshness');
        const after = await callTask();
        if (after.assignee?.userEmail !== OTHER_MEMBER) throw new Error(`the job moved the call task from ${OTHER_MEMBER} to ${after.assignee?.userEmail ?? 'nobody'}`);
        const restored = await restoreCallAssignee();
        console.log(`     assigned to ${ASSIGNEE}; cleared, the job refilled it; reassigned to ${OTHER_MEMBER}, the job left it there; CALL_ASSIGNEE_EMAIL back to "${restored}"`);
      },
    },
    {
      // make-it-ours converges: run it, then once more, and the second run writes nothing at all.
      name: 'hook-second-run',
      async run() {
        const version = JSON.parse(readFileSync(join(DEV, '../../packages/twenty-apps/alameen/package.json'), 'utf8')).version;
        const payload = { previousVersion: version, newVersion: version };
        await runJob('make-it-ours', payload);
        const second = await runJob('make-it-ours', payload);
        const wrote = { ...second.written, ...second.prefillRemoved };
        if (!second.written || Object.keys(wrote).length) throw new Error(`a second make-it-ours run wrote ${JSON.stringify(wrote)}`);
      },
    },
    {
      name: 'cleanup-make-it-ours',
      async run({ page }) {
        await removeProbes();
        await page.goto(FRONT);
        await page.getByText('اليوم', { exact: true }).first().click();
        await page.waitForURL(/\/page\//);
        await page.reload();
        await expectText(page, 'مكالمات مستحقة', 'اليوم after cleanup and a reload');
        await callsDueLoaded(page);
        await expectNoText(page, [callTitle], 'اليوم after cleanup');
        await shot(page, 'cleanup-make-it-ours');
      },
    },
  ];
  steps.cleanup = async () => {
    try { await restoreCallAssignee(); } finally { await removeProbes(); }
  };
  return steps;
};
