// Steps for one person per phone (features/person-merge.md, #64): A made with New in the UI and its phone typed
// there (+20 10 9999 0071), B made later through the API with the same phone, a different name, a city A
// lacks and a job title that differs, C on the next phone. Only a verified pair merges B into A: B leaves الناس and
// sits in the trash with اتدمج في = A, every Call, Task and Note of B (a trashed Call too) is A's, A's empty city is
// B's, the differing job title is written in a Note on A that names B, the merge is in الأحداث, C is untouched, and
// a second run changes none of the probes. A is saved well before B and the job runs with payload.now set so that
// only B is in its 15-minute window and settled (SETTLE_MINUTES): A is found by the phone search, not by the window.
// Probe phones are +2010999900 71 and 72; every probe name is unique per run, every probe id is tracked, and the last
// step soft-deletes the probes and their events.
import { newRecord } from './new-record.mjs';
import { OURS, untilServer, workspaceApi } from './api.mjs';
import { openTab } from './tabs.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const PHONE = { a: '1099990071', c: '1099990072' };
// person-merge-recent's window and settle time (src/logic-functions/person-merge-recent.logic-function.ts,
// src/jobs/person-merge-run.ts).
const RECENT_MINUTES = 15;

// Twenty hides zero-width characters inside some UI strings (placeholders); match through them (as verify.mjs).
const zw = (text) => new RegExp([...text].join('[\\u200b-\\u200d]*'));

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
  // Every record the steps make, by plural, so cleanup finds a probe that never got its name.
  const created = { people: [], calls: [], tasks: [], notes: [] };
  const track = (plural, id) => { if (id) created[plural].push(id); return id; };
  // The clock the job runs at: B's save plus the window less a second, so B (settled for 14 minutes) is in the
  // window and A, saved at least 5 s before B, is not.
  let jobNow = null;
  const { graphql, untilSaved, runJob, removeEventsAbout, route } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);

  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const personAnyState = async (id) =>
    (await gql(`{ people(filter: { id: { eq: "${id}" }, ${ANY_STATE} }) { edges { node { id deletedAt mergedIntoId city jobTitle
      brokerStatus inLeadsGroup updatedAt phones { primaryPhoneNumber additionalPhones } } } } }`)).people.edges[0]?.node ?? null;
  const createPerson = async (key, phone, extra = {}) =>
    track('people', (await gql('mutation($data: PersonCreateInput!) { createPerson(data: $data) { id } }', {
      data: { name: names[key], phones: { primaryPhoneNumber: phone, primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG' }, ...extra },
    })).createPerson.id);
  const create = async (singular, plural, data) =>
    track(plural, (await gql(`mutation($data: ${singular}CreateInput!) { create${singular}(data: $data) { id } }`, { data }))[`create${singular}`].id);
  const mergeRecent = () => runJob('person-merge-recent', { now: jobNow });

  // Soft-deletes the probes, their calls, tasks and notes (the merge Note too) and their events; safe to run twice.
  const removeProbes = async () => {
    const remove = async (plural, Plural, filter) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: { ${filter}, ${ANY_STATE} }, first: 200) { edges { node { id deletedAt } } } }`);
      const live = found.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id);
      if (live.length) await gql(`mutation { delete${Plural}(filter: { id: { in: ${JSON.stringify(live)} } }) { id } }`);
      return found.edges.map((e) => e.node.id);
    };
    const stamp = JSON.stringify(`%${run}%`);
    const byId = (plural) => (created[plural].length ? `or: [{ id: { in: ${JSON.stringify(created[plural])} } }, ` : null);
    const either = (plural, byName) => (byId(plural) ? `${byId(plural)}{ ${byName} }]` : byName);
    await remove('calls', 'Calls', either('calls', `name: { like: ${stamp} }`));
    await remove('tasks', 'Tasks', either('tasks', `title: { like: ${stamp} }`));
    // The merge Note is titled with B's name, which holds the stamp.
    await remove('notes', 'Notes', either('notes', `title: { like: ${stamp} }`));
    const people = await remove('people', 'People', either('people', `name: { lastName: { like: ${stamp} } }`));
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
        ids.a = track('people', await newRecord(page, () => page.getByRole('button', { name: 'Create new شخص' }).click()));
        await page.getByPlaceholder(zw('First name')).fill(names.a.firstName);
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
        // The verify login is English (LTR): the empty value sits at the box's start, and the field opens only on a
        // hover then a click there.
        await page.mouse.move(box.x + 40, box.y + box.height / 2);
        await page.waitForTimeout(300);
        await page.mouse.click(box.x + 40, box.y + box.height / 2);
        const input = page.locator('input[type="tel"]').filter({ visible: true }).last();
        try { await input.waitFor({ timeout: 10000 }); }
        catch { throw new Error('the phones field opened no phone input'); }
        // The phone input has no default country, so a national 010… reads as +010… and is refused; typed with +20
        // it saves as Twenty stores every Egyptian number (1099990071, +20). National and +20 forms are the same key in
        // phone.spec.ts.
        await input.fill('+20 10 9999 0071');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Escape');
        await untilSaved('people', ids.a, 'phones { primaryPhoneNumber }', (p) => p?.phones?.primaryPhoneNumber?.replace(/\D/g, '').endsWith(PHONE.a));

        // A's last own change; its Call and Note change other records, not A.
        await gql('mutation($data: PersonUpdateInput!) { updatePerson(id: "' + ids.a + '", data: $data) { id } }', {
          data: { jobTitle: 'مهندس تجربة', brokerStatus: 'NOT_BROKER' },
        });
        await create('Call', 'calls', { name: titles.callA, personId: ids.a });
        const noteA = await create('Note', 'notes', { title: titles.noteA });
        await gql('mutation($data: NoteTargetCreateInput!) { createNoteTarget(data: $data) { id } }', { data: { noteId: noteA, targetPersonId: ids.a } });

        // B at least 5 s after A's last change, so a window can hold B and not A.
        await page.waitForTimeout(5000);
        // B: the same phone with +20, another name, a city A lacks, another job title, marked سمسار and in the leads
        // group; a Task, a Call, and a Call that is then trashed. C: the next phone.
        ids.b = await createPerson('b', PHONE.a, { city: `دسوق ${run}`, jobTitle: 'محاسب تجربة', brokerStatus: 'BROKER', inLeadsGroup: true });
        const task = await create('Task', 'tasks', { title: titles.taskB });
        await gql('mutation($data: TaskTargetCreateInput!) { createTaskTarget(data: $data) { id } }', { data: { taskId: task, targetPersonId: ids.b } });
        await create('Call', 'calls', { name: titles.callB, personId: ids.b });
        ids.callTrashed = await create('Call', 'calls', { name: titles.callTrashed, personId: ids.b });
        await gql(`mutation { deleteCalls(filter: { id: { in: ["${ids.callTrashed}"] } }) { id } }`);
        ids.c = await createPerson('c', PHONE.c);
        const { people: saved } = await gql(`{ people(filter: { id: { in: ${JSON.stringify([ids.a, ids.b])} } }) { edges { node { id updatedAt } } } }`);
        const at = Object.fromEntries(saved.edges.map((e) => [e.node.id, Date.parse(e.node.updatedAt)]));
        if (!(at[ids.b] - at[ids.a] >= 2000)) throw new Error(`A was saved too close to B (${at[ids.b] - at[ids.a]} ms) for the window to tell them apart`);
        jobNow = new Date(at[ids.b] + RECENT_MINUTES * 60_000 - 1000).toISOString();
        await shot(page, 'person-merge-setup');
      },
    },
    {
      name: 'person-merge-run',
      async run({ page }) {
        for (const summary of [await mergeRecent(), await runJob('person-merge-nightly')]) {
          if (!summary.skipped?.some((row) => row.reason === 'unverified' && row.ids.includes(ids.a) && row.ids.includes(ids.b))) {
            throw new Error('Shared line was not held for verification');
          }
          for (const id of [ids.a, ids.b]) {
            const person = await personAnyState(id);
            if (!person || person.deletedAt || person.mergedIntoId) throw new Error('Scheduled job merged an unverified caller');
          }
        }
        const query = '+20' + PHONE.a;
        const denied = await route('/caller-lookup', { query, review: 'merge' }, 'agent');
        if (denied.ok !== false) throw new Error('A salesperson could review a destructive merge');
        const review = await route('/caller-lookup', { query, review: 'merge' });
        if (!review.revision || review.matches.length !== 2) throw new Error('Expected two masked callers');
        const approved = await route('/caller-lookup', {
          query, action: 'merge', confirmed: true, revision: review.revision, keeperId: ids.a, duplicateId: ids.b,
        });
        if (approved.savedId !== ids.a) throw new Error('Verified merge failed: ' + JSON.stringify(approved));

        // B: in the trash, merged into A. C: live and untouched.
        const b = await untilServer('B in the trash, merged into A', () => personAnyState(ids.b), (p) => !!p?.deletedAt && p.mergedIntoId === ids.a);
        if (!b) throw new Error('B is gone entirely');
        const c = await personAnyState(ids.c);
        if (c?.deletedAt || c?.mergedIntoId) throw new Error(`C was touched: ${JSON.stringify(c)}`);

        // A: the city it lacked, its own job title, both phones' key once.
        const a = await personAnyState(ids.a);
        if (a.city !== `دسوق ${run}`) throw new Error(`A's city is ${a.city}, expected B's`);
        if (a.jobTitle !== 'مهندس تجربة') throw new Error(`A's job title is ${a.jobTitle}, expected A's own`);
        if (a.brokerStatus !== 'BROKER') throw new Error(`A's brokerStatus is ${a.brokerStatus}, expected B's BROKER (a broker stays one)`);
        if (a.inLeadsGroup !== true) throw new Error('A is not in the leads group, though B was');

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
        for (const text of ['محاسب تجربة', '14 يوم', 'اتنقل للشخص ده']) {
          if (!merge.bodyV2?.markdown?.includes(text)) throw new Error(`the merge Note does not hold "${text}": ${merge.bodyV2?.markdown}`);
        }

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
      // Scoped to the probes: other records of the workspace may be merged by the same run.
      name: 'person-merge-rerun',
      async run() {
        const before = await Promise.all([ids.a, ids.b, ids.c].map(personAnyState));
        const merges = async () => (await gql(`{ opsEvents(filter: { eventType: { eq: "crm.person.merged" }, subjectId: { eq: "${ids.a}" } }) { totalCount } }`)).opsEvents.totalCount;
        const notes = async () => (await gql(`{ notes(filter: { title: { like: ${JSON.stringify(`اتدمج%${run}%`)} } }) { totalCount } }`)).notes.totalCount;
        await mergeRecent();
        const after = await Promise.all([ids.a, ids.b, ids.c].map(personAnyState));
        const changed = after.filter((p, i) => JSON.stringify(p) !== JSON.stringify(before[i]));
        if (changed.length) throw new Error(`a second person-merge-recent changed probes: ${JSON.stringify(changed)}`);
        if ((await merges()) !== 1) throw new Error('a second run wrote another merge event');
        if ((await notes()) !== 1) throw new Error('a second run wrote another merge Note');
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

// Registers this module's steps with verify.mjs (groups.mjs), with the app files only this feature reads.
const APP = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'person-merge',
  order: 230,
  steps: personMergeSteps,
  scope: [
    { glob: `${APP}/jobs/{phone,person-merge,person-merge-run}.ts`, why: 'one person per phone' },
    { glob: `${APP}/logic-functions/person-merge-{recent,nightly}.logic-function.ts`, why: 'the merge jobs' },
    { glob: `${APP}/command-center/crm/merge-events.ts`, why: 'the merge event line' },
    { glob: `${APP}/fields/person-merged-{into,from}.field.ts`, why: 'the merged-into link' },
    { glob: '.claude/skills/verify/tabs.mjs', why: 'person-merge.mjs imports the record-tab helpers' },
  ],
};
