// Steps for one person per phone (features/person-merge.md, #64): A made with New in the UI and its phone typed
// there nationally (010 9999 0071), B made later with the same phone as +20 1099990071, a different name, a city A
// lacks and a job title that differs, C on the next phone. person-merge-recent merges B into A: B leaves الناس and
// sits in the trash with اتدمج في = A, every Call, Task and Note of B (a trashed Call too) is A's, A's empty city is
// B's, the differing job title is written in a Note on A that names B, the merge is in الأحداث, C is untouched, and
// a second run writes nothing. Probe phones are +2010999900 71 and 72; every probe name is unique per run and the
// last step soft-deletes the probes and their events.
import { newRecord } from './new-record.mjs';
import { OURS, untilServer, workspaceApi } from './api.mjs';
import { openTab } from './tabs.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const PHONE = { a: '1099990071', c: '1099990072' };

export const personMergeSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const names = {
    a: { firstName: 'دمج', lastName: `تجربة أ ${run}` },
    b: { firstName: 'Merge', lastName: `Probe B ${run}` },
    c: { firstName: 'دمج', lastName: `تجربة ج ${run}` },
  };
  const full = (key) => `${names[key].firstName} ${names[key].lastName}`;
  const titles = {
    callA: `مكالمة دمج أ ${run}`,
    callB: `مكالمة دمج ب ${run}`,
    callTrashed: `مكالمة دمج محذوفة ${run}`,
    noteA: `ملاحظة دمج أ ${run}`,
    taskB: `مهمة دمج ب ${run}`,
  };
  const ids = { a: null, b: null, c: null, callTrashed: null };
  const { graphql, untilSaved, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);

  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const personAnyState = async (id) =>
    (await gql(`{ people(filter: { id: { eq: "${id}" }, ${ANY_STATE} }) { edges { node { id deletedAt mergedIntoId city jobTitle
      phones { primaryPhoneNumber additionalPhones } } } } }`)).people.edges[0]?.node ?? null;
  const createPerson = async (key, phone, extra = {}) =>
    (await gql('mutation($data: PersonCreateInput!) { createPerson(data: $data) { id } }', {
      data: { name: names[key], phones: { primaryPhoneNumber: phone, primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG' }, ...extra },
    })).createPerson.id;
  const mergeRecent = () => runJob('person-merge-recent', { now: new Date().toISOString() });

  // Soft-deletes the probes, their calls, tasks and notes (the merge Note too) and their events; safe to run twice.
  const removeProbes = async () => {
    const remove = async (plural, Plural, filter) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: { ${filter}, ${ANY_STATE} }, first: 200) { edges { node { id deletedAt } } } }`);
      const live = found.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id);
      if (live.length) await gql(`mutation { delete${Plural}(filter: { id: { in: ${JSON.stringify(live)} } }) { id } }`);
      return found.edges.map((e) => e.node.id);
    };
    const stamp = JSON.stringify(`%${run}%`);
    await remove('calls', 'Calls', `name: { like: ${stamp} }`);
    await remove('tasks', 'Tasks', `title: { like: ${stamp} }`);
    await remove('notes', 'Notes', `title: { like: ${stamp} }`);
    const people = await remove('people', 'People', `name: { lastName: { like: ${stamp} } }`);
    await removeEventsAbout(people);
  };

  const steps = [
    {
      // A as a salesperson makes it: New on الناس (saved empty, named after), then the phone typed on its page the
      // national way. A Call and a Note on A, by API.
      name: 'person-merge-setup',
      async run({ page }) {
        // A live probe left on these phones by a failed run would join the cluster.
        const { people: stale } = await gql(`{ people(filter: { or: [{ phones: { primaryPhoneNumber: { like: "%${PHONE.a}" } } },
          { phones: { primaryPhoneNumber: { like: "%${PHONE.c}" } } }] }) { edges { node { id name { lastName } } } } }`);
        const others = stale.edges.filter((e) => !String(e.node.name?.lastName).includes(String(run)));
        if (others.length) throw new Error(`live people already on the probe phones: ${others.map((e) => `${e.node.id} ${e.node.name?.lastName}`).join(', ')}; trash them first`);

        await page.getByText('الناس', { exact: true }).first().click();
        await page.waitForURL(/\/objects\/people/);
        ids.a = await newRecord(page, () => page.getByRole('button', { name: 'Create new شخص' }).click());
        await page.getByPlaceholder(/First name/).fill(names.a.firstName);
        await page.keyboard.press('Tab');
        await page.keyboard.type(names.a.lastName);
        await page.keyboard.press('Enter');
        await untilSaved('people', ids.a, 'name { firstName lastName }', { name: names.a });
        await page.getByRole('button', { name: 'Close side panel' }).click();

        await page.goto(`${FRONT}/object/person/${ids.a}`);
        const phones = page.locator('[id^="fields-"][id$="-phones"]').first();
        await phones.scrollIntoViewIfNeeded();
        const box = await phones.boundingBox();
        if (!box) throw new Error('no phones field on the person page');
        await page.mouse.move(box.x + box.width - 30, box.y + box.height / 2);
        await page.waitForTimeout(300);
        await page.mouse.click(box.x + box.width - 30, box.y + box.height / 2);
        const input = page.locator('input[type="tel"]').filter({ visible: true }).last();
        try { await input.waitFor({ timeout: 10000 }); }
        catch { throw new Error('the phones field opened no phone input'); }
        await input.fill('010 9999 0071');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Escape');
        await untilSaved('people', ids.a, 'phones { primaryPhoneNumber }', (p) => p?.phones?.primaryPhoneNumber?.replace(/\D/g, '').endsWith(PHONE.a));

        await gql('mutation($data: PersonUpdateInput!) { updatePerson(id: "' + ids.a + '", data: $data) { id } }', { data: { jobTitle: 'مهندس تجربة' } });
        await gql('mutation($data: CallCreateInput!) { createCall(data: $data) { id } }', { data: { name: titles.callA, personId: ids.a } });
        const noteA = (await gql('mutation($data: NoteCreateInput!) { createNote(data: $data) { id } }', { data: { title: titles.noteA } })).createNote.id;
        await gql('mutation($data: NoteTargetCreateInput!) { createNoteTarget(data: $data) { id } }', { data: { noteId: noteA, targetPersonId: ids.a } });

        // B: the same phone with +20, another name, a city A lacks, another job title; a Task, a Call, and a Call
        // that is then trashed. C: the next phone.
        ids.b = await createPerson('b', PHONE.a, { city: `دسوق ${run}`, jobTitle: 'محاسب تجربة' });
        const task = (await gql('mutation($data: TaskCreateInput!) { createTask(data: $data) { id } }', { data: { title: titles.taskB } })).createTask.id;
        await gql('mutation($data: TaskTargetCreateInput!) { createTaskTarget(data: $data) { id } }', { data: { taskId: task, targetPersonId: ids.b } });
        await gql('mutation($data: CallCreateInput!) { createCall(data: $data) { id } }', { data: { name: titles.callB, personId: ids.b } });
        ids.callTrashed = (await gql('mutation($data: CallCreateInput!) { createCall(data: $data) { id } }', { data: { name: titles.callTrashed, personId: ids.b } })).createCall.id;
        await gql(`mutation { deleteCalls(filter: { id: { in: ["${ids.callTrashed}"] } }) { id } }`);
        ids.c = await createPerson('c', PHONE.c);
        await shot(page, 'person-merge-setup');
      },
    },
    {
      name: 'person-merge-run',
      async run({ page }) {
        const summary = await mergeRecent();
        if (!(summary?.merged >= 1)) throw new Error(`person-merge-recent merged nothing: ${JSON.stringify(summary)}`);

        // B: in the trash, merged into A. C: live and untouched.
        const b = await untilServer('B in the trash, merged into A', () => personAnyState(ids.b), (p) => !!p?.deletedAt && p.mergedIntoId === ids.a);
        if (!b) throw new Error('B is gone entirely');
        const c = await personAnyState(ids.c);
        if (c?.deletedAt || c?.mergedIntoId) throw new Error(`C was touched: ${JSON.stringify(c)}`);

        // A: the city it lacked, its own job title, both phones' key once.
        const a = await personAnyState(ids.a);
        if (a.city !== `دسوق ${run}`) throw new Error(`A's city is ${a.city}, expected B's`);
        if (a.jobTitle !== 'مهندس تجربة') throw new Error(`A's job title is ${a.jobTitle}, expected A's own`);

        // Every reference of B is A's, the trashed Call included (read with trashed rows).
        const { calls } = await gql(`{ calls(filter: { name: { in: ${JSON.stringify([titles.callA, titles.callB, titles.callTrashed])} }, ${ANY_STATE} }) { edges { node { name personId deletedAt } } } }`);
        const notOnA = calls.edges.filter((e) => e.node.personId !== ids.a);
        if (calls.edges.length !== 3 || notOnA.length) throw new Error(`calls not on A: ${JSON.stringify(calls.edges)}`);
        const { taskTargets } = await gql(`{ taskTargets(filter: { targetPersonId: { eq: "${ids.b}" }, ${ANY_STATE} }) { totalCount } }`);
        if (taskTargets.totalCount) throw new Error(`${taskTargets.totalCount} task target(s) still on B`);

        // The merge Note on A names B and holds B's job title.
        const { noteTargets } = await gql(`{ noteTargets(filter: { targetPersonId: { eq: "${ids.a}" } }) { edges { node { note { title bodyV2 { markdown } } } } } }`);
        const merge = noteTargets.edges.map((e) => e.node.note).find((n) => n?.title?.startsWith('اتدمج'));
        if (!merge) throw new Error(`no merge Note on A: ${JSON.stringify(noteTargets.edges)}`);
        if (!merge.title.includes(full('b'))) throw new Error(`the merge Note's title "${merge.title}" does not name B`);
        if (!merge.bodyV2?.markdown?.includes('محاسب تجربة')) throw new Error(`the merge Note does not hold B's job title: ${merge.bodyV2?.markdown}`);

        // A's page after a reload: both live Calls on its card, B's Task, both Notes.
        await page.goto(`${FRONT}/object/person/${ids.a}`);
        await page.reload();
        await expectText(page, full('a'), "A's page after a reload");
        await page.locator('a[data-testid^="tab-"]', { hasText: 'العميل' }).first().click();
        await expectText(page, titles.callA, "A's own call on its calls card");
        await expectText(page, titles.callB, "B's call on A's calls card");
        if (await page.getByText(titles.callTrashed, { exact: true }).count()) throw new Error('the trashed call shows on A');
        await shot(page, 'person-merge-calls');
        await openTab(page, '(Tasks|المهام)', { shows: page.getByText(titles.taskB, { exact: true }).first() });
        await openTab(page, '(Notes|الملاحظات)', { shows: page.getByText(merge.title, { exact: true }).first() });
        await expectText(page, titles.noteA, "A's own note");
        await shot(page, 'person-merge-notes');

        // B is not on الناس.
        await page.getByText('الناس', { exact: true }).first().click();
        await page.waitForURL(/\/objects\/people/);
        await page.reload();
        await page.locator('[data-testid^="row-id-"]').first().waitFor();
        if (await page.locator(`[data-testid="row-id-${ids.b}"]`).count()) throw new Error('B is still on الناس after a reload');

        // The merge in الأحداث, about A.
        const { opsEvents } = await gql(`{ opsEvents(filter: { eventType: { eq: "crm.person.merged" }, subjectId: { eq: "${ids.a}" } }) { edges { node { id name payload } } } }`);
        if (opsEvents.edges.length !== 1) throw new Error(`${opsEvents.edges.length} merge events about A, expected 1`);
        const event = opsEvents.edges[0].node;
        await page.getByText('الأحداث', { exact: true }).first().click();
        await page.waitForURL(/\/objects\/opsEvents/);
        await page.reload();
        try { await page.locator(`[data-testid="row-id-${event.id}"]`).first().waitFor({ state: 'visible', timeout: 15000 }); }
        catch { throw new Error(`الأحداث does not show "${event.name}" after a reload`); }
        await shot(page, 'person-merge-event');
      },
    },
    {
      name: 'person-merge-rerun',
      async run() {
        const summary = await mergeRecent();
        if (summary?.written !== 0) throw new Error(`a second person-merge-recent wrote ${summary?.written} rows: ${JSON.stringify(summary)}`);
      },
    },
    {
      name: 'cleanup-person-merge',
      async run() {
        await removeProbes();
        const { people } = await gql(`{ people(filter: { name: { lastName: { like: ${JSON.stringify(`%${run}%`)} } } }) { totalCount } }`);
        if (people.totalCount) throw new Error(`${people.totalCount} probe person(s) still live after cleanup`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};
