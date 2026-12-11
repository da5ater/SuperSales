// Steps for the lead lifecycle (features/leads.md, "Lead lifecycle"): the booked time, the reminder chain of a
// quiet lead (nudge, escalation, close) and what resets or pauses it, objections on a Call, lost reasons counted,
// and the first-reply time. Every job run is lead-lifecycle at the real clock, so the rest of the workspace gets
// only what the daily run would give it; time passing is simulated by moving a probe's own dates back (its
// createdAt, a call's calledAt, a task's createdAt, which is the chain's step clock). Every step makes its own
// probes (names end in the run's stamp, phones +20109999006x) and the last step soft-deletes them, their calls,
// their tasks and their events.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OURS, workspaceApi } from './api.mjs';

const DAY = 86_400_000;
const MIN = 60_000;
const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const LEAD_KINDS = ['LEAD_NUDGE', 'LEAD_ESCALATION', 'LEAD_CLOSE'];
const ZERO = { tasks: 0, taskTargets: 0, tasksDone: 0, tasksAssigned: 0, firstReplyAt: 0, replySpeed: 0, events: 0, eventsFailed: 0 };
const HERE = dirname(fileURLToPath(import.meta.url));

export const leadLifecycleSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const ids = {};
  let phone = 60;
  // Lead tasks of people that are not probes, after the first run: the steps must leave them as they are.
  let othersBefore = null;

  const iso = (ms) => new Date(ms).toISOString();
  const fullName = (key) => `عميل تجربة ${key} ${run}`;
  // A probe lead made through the API, `ago` ms old (its createdAt is the chain's baseline). Unless a step says
  // otherwise it is one we contacted first (DIRECT_OUTREACH), so its reply speed is not measured.
  const makeLead = async (key, data, ago = 0) => {
    ids[key] = (await gql(`mutation($data: PersonCreateInput!) { createPerson(data: $data) { id } }`, {
      data: {
        name: { firstName: 'عميل', lastName: `تجربة ${key} ${run}` },
        phones: { primaryPhoneNumber: `10999900${phone++}`, primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' },
        leadSource: 'DIRECT_OUTREACH',
        createdAt: iso(Date.now() - ago),
        ...data,
      },
    })).createPerson.id;
    return ids[key];
  };
  const person = async (key, fields) => (await gql(`{ person(filter: { id: { eq: "${ids[key]}" } }) { ${fields} } }`)).person;
  // A probe's lead tasks, trashed ones included, in step order then oldest first (the steps move createdAt back).
  const tasksOf = async (key) =>
    (await gql(`{ taskTargets(filter: { targetPersonId: { eq: "${ids[key]}" }, ${ANY_STATE} }) { edges { node { task { id title taskKind status createdAt deletedAt assigneeId } } } } }`))
      .taskTargets.edges.map((e) => e.node.task)
      .filter((t) => t && LEAD_KINDS.includes(t.taskKind))
      .sort((a, b) => LEAD_KINDS.indexOf(a.taskKind) - LEAD_KINDS.indexOf(b.taskKind) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const expectKinds = async (key, want, what) => {
    const got = (await tasksOf(key)).map((t) => `${t.taskKind}:${t.status}`);
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: probe ${key} has lead tasks ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  };
  // Moves a record's date back by `ms`: the steps' way to let time pass without moving the job's clock.
  const moveBack = async (singular, id, field, ms) => {
    const plural = { task: 'tasks', call: 'calls', person: 'people' }[singular];
    const { [plural]: found } = await gql(`{ ${plural}(filter: { id: { eq: "${id}" } }) { edges { node { ${field} } } } }`);
    const was = found.edges[0].node[field];
    const name = singular[0].toUpperCase() + singular.slice(1);
    await gql(`mutation($data: ${name}UpdateInput!) { update${name}(id: "${id}", data: $data) { id } }`, { data: { [field]: iso(Date.parse(was) - ms) } });
  };
  const lifecycle = async () => {
    const summary = await runJob('lead-lifecycle', {});
    if (!summary?.written) throw new Error(`lead-lifecycle returned ${JSON.stringify(summary)}`);
    return summary;
  };
  // A second run right after writes nothing at all.
  const expectIdle = async (what) => {
    const { written } = await lifecycle();
    if (JSON.stringify(written) !== JSON.stringify(ZERO)) throw new Error(`${what}: a second run wrote ${JSON.stringify(written)}`);
  };
  const eventsAbout = async (key) =>
    (await gql(`{ opsEvents(filter: { personId: { eq: "${ids[key]}" }, eventType: { startsWith: "crm.lead." } }, orderBy: [{ occurredAt: AscNullsFirst }]) { edges { node { name eventType payload } } } }`))
      .opsEvents.edges.map((e) => e.node);
  const othersOpen = async () =>
    (await gql(`{ tasks(filter: { taskKind: { in: [${LEAD_KINDS.join(', ')}] }, status: { in: [TODO, IN_PROGRESS] } }, first: 200) { edges { node { id taskTargets { edges { node { targetPersonId } } } } } } }`))
      .tasks.edges.map((e) => e.node)
      .filter((t) => !t.taskTargets.edges.some((e) => Object.values(ids).includes(e.node.targetPersonId)))
      .map((t) => t.id)
      .sort()
      .join(',');

  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  // Twenty mounts a field's editor on hover, so a click lands only after the pointer has rested on it.
  const recordField = (page, field) => page.locator(`[id^="fields-"][id$="-${field}"]`).first();
  const clickRecordField = async (page, field) => {
    const target = recordField(page, field);
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.waitForTimeout(300);
    await page.mouse.click(box.x + 40, box.y + box.height / 2);
  };
  const chooseOnRecord = async (page, field, option) => {
    await clickRecordField(page, field);
    await page.getByRole('listbox').getByText(option, { exact: true }).click();
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
  };
  const openClientTab = async (page, key) => {
    await page.goto(`${FRONT}/object/person/${ids[key]}`);
    await page.getByText('العميل', { exact: true }).filter({ visible: true }).first().click();
    await recordField(page, 'buyerStage').waitFor();
  };
  // Opens a view of an object's index page through the view picker and reloads it, so the rows are the server's.
  const openView = async (page, path, name) => {
    await page.goto(`${FRONT}/objects/${path}`);
    // The view picker is the dropdown left of the view bar (Twenty's dropdown id view-picker).
    await page.locator('[aria-controls*="view-picker"]').filter({ visible: true }).first().click();
    await page.getByText(name, { exact: true }).filter({ visible: true }).last().click();
    await page.waitForURL(/viewId=/);
    await page.reload();
  };
  // The kanban column a card sits in: the header whose left edge is nearest the card's.
  const columnOf = async (page, text, headers) => {
    const card = page.locator('[data-rfd-draggable-id]', { hasText: text }).first();
    try { await card.waitFor({ timeout: 15000 }); } catch { return null; }
    const box = await card.boundingBox();
    let best = null;
    for (const header of headers) {
      const h = await page.getByText(header, { exact: true }).filter({ visible: true }).first().boundingBox().catch(() => null);
      if (h && h.x <= box.x + box.width && (!best || Math.abs(h.x - box.x) < best.d)) best = { header, d: Math.abs(h.x - box.x) };
    }
    return best?.header ?? null;
  };

  const removeProbes = async () => {
    const people = (await gql(`{ people(filter: { name: { lastName: { like: ${JSON.stringify(`%${run}`)} } }, ${ANY_STATE} }) { edges { node { id } } } }`)).people.edges.map((e) => e.node.id);
    if (!people.length) return;
    const list = JSON.stringify(people);
    const targets = (await gql(`{ taskTargets(filter: { targetPersonId: { in: ${list} }, ${ANY_STATE} }, first: 200) { edges { node { taskId } } } }`)).taskTargets.edges.map((e) => e.node.taskId);
    if (targets.length) await gql(`mutation { deleteTasks(filter: { id: { in: ${JSON.stringify([...new Set(targets)])} } }) { id } }`);
    await gql(`mutation { deleteCalls(filter: { personId: { in: ${list} } }) { id } }`);
    await gql(`mutation { deletePeople(filter: { id: { in: ${list} } }) { id } }`);
    await removeEventsAbout(people);
  };

  const steps = [
    {
      // المعاد المحجوز set on a buyer's العميل tab: shown after a reload, on المواعيد and on the buyers' board, and
      // the API reads it.
      name: 'lead-booked-at',
      async run({ page }) {
        await makeLead('booked', { buyerStage: 'CALL_BOOKED' });
        await openClientTab(page, 'booked');
        await clickRecordField(page, 'bookedAt');
        const tomorrow = new Date(Date.now() + DAY);
        tomorrow.setHours(11, 0, 0, 0);
        const typed = `${String(tomorrow.getMonth() + 1).padStart(2, '0')}/${String(tomorrow.getDate()).padStart(2, '0')}/${tomorrow.getFullYear()} 11:00 AM`;
        // The picker opens on today's date and time (mm/dd/yyyy hh:mm AM) in a masked input that sets no value
        // attribute and has no placeholder: find it by its live value.
        await page.waitForTimeout(500);
        let input = null;
        for (const candidate of await page.locator('input').filter({ visible: true }).all()) {
          if ((await candidate.inputValue()).includes('/')) { input = candidate; break; }
        }
        if (!input) throw new Error('the booked time picker shows no date input');
        await input.click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type(typed);
        await page.keyboard.press('Enter');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(1000);
        const saved = (await person('booked', 'bookedAt')).bookedAt;
        if (!saved || Date.parse(saved) !== tomorrow.getTime()) throw new Error(`the server holds bookedAt ${saved}, expected ${tomorrow.toISOString()} (typed ${typed})`);
        await page.reload();
        await page.getByText('العميل', { exact: true }).filter({ visible: true }).first().click();
        const shown = await recordField(page, 'bookedAt').innerText();
        if (!shown.includes('11:00')) throw new Error(`the booked time shows "${shown}" after a reload, expected 11:00 tomorrow`);
        await openView(page, 'people', 'المواعيد');
        await expectText(page, fullName('booked'), 'the probe on المواعيد after a reload');
        await openView(page, 'people', 'المشترين');
        const card = page.locator('[data-rfd-draggable-id]', { hasText: fullName('booked') }).first();
        await card.waitFor();
        if (!(await card.innerText()).includes('11:00')) throw new Error(`the buyers' board card does not show the booked time: ${await card.innerText()}`);
        await shot(page, 'lead-booked-at');
      },
    },
    {
      // A buyer silent for 2 days and a minute gets one nudge, targeting them, on تذكيرات العملاء and in الأحداث;
      // the next run writes nothing.
      name: 'lead-chain-nudge',
      async run({ page }) {
        await makeLead('quiet', { buyerStage: 'STARTED' }, 2 * DAY + MIN);
        const { written } = await lifecycle();
        if (written.tasks < 1 || written.eventsFailed) throw new Error(`the first run wrote ${JSON.stringify(written)}`);
        othersBefore = await othersOpen();
        await expectKinds('quiet', ['LEAD_NUDGE:TODO'], 'after the first run');
        const [nudge] = await tasksOf('quiet');
        if (!nudge.title.startsWith('عميل ساكت · مفيش تواصل: ') || !nudge.title.includes(fullName('quiet'))) throw new Error(`the nudge is titled "${nudge.title}"`);
        const members = (await gql('{ workspaceMembers { edges { node { id userEmail } } } }')).workspaceMembers.edges.map((e) => e.node);
        const mohamed = members.find((m) => m.userEmail === 'mohamed@alameen.dev')?.id;
        if (nudge.assigneeId !== mohamed) throw new Error(`the nudge is assigned to ${nudge.assigneeId}, expected Mohamed (LEAD_ASSIGNEE_EMAIL)`);
        await expectIdle('lead-chain-nudge');
        await openView(page, 'tasks', 'تذكيرات العملاء');
        await expectText(page, nudge.title, 'the nudge on تذكيرات العملاء after a reload');
        const [event] = await eventsAbout('quiet');
        if (event?.name !== `مشتري ساكت من 2 يوم (مفيش تواصل): ⁨${fullName('quiet')}⁩`) throw new Error(`the event reads ${JSON.stringify(event)}`);
        await page.goto(`${FRONT}/objects/opsEvents`);
        await page.reload();
        await expectText(page, event.name, 'the nudge line in الأحداث after a reload');
        await shot(page, 'lead-chain-nudge');
      },
    },
    {
      // Three days after the nudge, the escalation; seven after that, the close task. The stage is never written.
      name: 'lead-chain-escalate-close',
      async run() {
        const [nudge] = await tasksOf('quiet');
        await moveBack('task', nudge.id, 'createdAt', 3 * DAY);
        await lifecycle();
        await expectKinds('quiet', ['LEAD_NUDGE:TODO', 'LEAD_ESCALATION:TODO'], 'three days after the nudge');
        const escalation = (await tasksOf('quiet'))[1];
        await moveBack('task', escalation.id, 'createdAt', 7 * DAY);
        await lifecycle();
        await expectKinds('quiet', ['LEAD_NUDGE:TODO', 'LEAD_ESCALATION:TODO', 'LEAD_CLOSE:TODO'], 'seven days after the escalation');
        await expectIdle('lead-chain-escalate-close');
        const { buyerStage, lostReason } = await person('quiet', 'buyerStage lostReason');
        if (buyerStage !== 'STARTED' || lostReason !== null) throw new Error(`the job wrote the lead: buyerStage ${buyerStage}, lostReason ${lostReason}`);
        const lines = (await eventsAbout('quiet')).map((e) => e.name);
        if (lines.length !== 3 || !lines[2].startsWith('ساكت من ')) throw new Error(`the events read ${JSON.stringify(lines)}`);
      },
    },
    {
      // A call logged on the lead (outcome مهتم) ends the period: its three tasks are done and none is made; two
      // days after the call a new nudge comes, with a new id.
      name: 'lead-chain-call-resets',
      async run({ page }) {
        const before = (await tasksOf('quiet')).map((t) => t.id);
        await page.goto(`${FRONT}/object/person/${ids.quiet}`);
        await page.getByText('العميل', { exact: true }).filter({ visible: true }).first().click();
        await page.locator('[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-calls:"]').first().click();
        await page.getByText('Add New', { exact: true }).last().click();
        const title = page.getByPlaceholder('الخلاصة');
        if (!(await title.waitFor({ timeout: 4000 }).then(() => true, () => false))) {
          await page.getByText(/^(Untitled|بدون عنوان)$/).last().click();
          await title.waitFor();
        }
        await title.fill(`مكالمة تجربة ${run}`);
        await page.keyboard.press('Enter');
        await page.getByRole('button', { name: 'Close side panel' }).click();
        const call = (await gql(`{ calls(filter: { personId: { eq: "${ids.quiet}" } }) { edges { node { id } } } }`)).calls.edges[0]?.node;
        if (!call) throw new Error('the call logged on the probe is not on the server');
        await page.goto(`${FRONT}/object/call/${call.id}`);
        await chooseOnRecord(page, 'outcome', 'مهتم');
        await page.goto(`${FRONT}/objects/people`);
        const { written } = await lifecycle();
        if (written.tasksDone < 3) throw new Error(`the run after the call settled ${written.tasksDone} tasks: ${JSON.stringify(written)}`);
        await expectKinds('quiet', ['LEAD_NUDGE:DONE', 'LEAD_ESCALATION:DONE', 'LEAD_CLOSE:DONE'], 'after the call');
        await moveBack('call', call.id, 'calledAt', 2 * DAY + MIN);
        await lifecycle();
        const after = await tasksOf('quiet');
        const fresh = after.filter((t) => !before.includes(t.id));
        if (fresh.length !== 1 || fresh[0].taskKind !== 'LEAD_NUDGE' || fresh[0].status !== 'TODO') throw new Error(`two days after the call: ${JSON.stringify(after)}`);
        await shot(page, 'lead-chain-call-resets');
      },
    },
    {
      // A call nobody answered is no contact: the escalation still comes on schedule.
      name: 'lead-chain-no-answer',
      async run() {
        await makeLead('unanswered', { buyerStage: 'STARTED' }, 2 * DAY + MIN);
        await lifecycle();
        await gql(`mutation { createCall(data: { name: ${JSON.stringify(`مكالمة مردش تجربة ${run}`)}, personId: "${ids.unanswered}", outcome: NO_ANSWER }) { id } }`);
        const [nudge] = await tasksOf('unanswered');
        await moveBack('task', nudge.id, 'createdAt', 3 * DAY);
        await lifecycle();
        await expectKinds('unanswered', ['LEAD_NUDGE:TODO', 'LEAD_ESCALATION:TODO'], 'after an unanswered call');
      },
    },
    {
      // A follow-up or a booked time in the future pauses the chain; once it has passed, the chain counts from it.
      name: 'lead-chain-paused',
      async run() {
        await makeLead('followUp', { buyerStage: 'STARTED', followUpAt: iso(Date.now() + DAY) }, 10 * DAY);
        await makeLead('bookedLater', { buyerStage: 'CALL_BOOKED', bookedAt: iso(Date.now() + DAY) }, 10 * DAY);
        await lifecycle();
        await expectKinds('followUp', [], 'a follow-up tomorrow');
        await expectKinds('bookedLater', [], 'a call booked tomorrow');
        await gql(`mutation { updatePerson(id: "${ids.followUp}", data: { followUpAt: "${iso(Date.now() - 2 * DAY - MIN)}" }) { id } }`);
        await gql(`mutation { updatePerson(id: "${ids.bookedLater}", data: { bookedAt: "${iso(Date.now() - DAY - MIN)}" }) { id } }`);
        await lifecycle();
        await expectKinds('followUp', ['LEAD_NUDGE:TODO'], 'a follow-up two days past');
        await expectKinds('bookedLater', ['LEAD_NUDGE:TODO'], 'a booked call a day past');
        // Counted from the follow-up and the booked time, not from the person made ten days ago.
        const [followUp] = await eventsAbout('followUp');
        const [booked] = await eventsAbout('bookedLater');
        if (followUp?.payload.silentDays !== 2 || booked?.payload.silentDays !== 1 || booked?.payload.reason !== 'missedBooking') {
          throw new Error(`the anchors are not the plan's times: ${JSON.stringify([followUp?.payload, booked?.payload])}`);
        }
      },
    },
    {
      // Each stage says why: a qualified buyer with no call booked, a seller stopped mid-intake.
      name: 'lead-chain-qualified',
      async run() {
        await makeLead('qualified', { buyerStage: 'QUALIFIED' }, DAY + MIN);
        await makeLead('seller', { sellerStage: 'STARTED' }, 2 * DAY + MIN);
        await lifecycle();
        const [qualified] = await tasksOf('qualified');
        const [seller] = await tasksOf('seller');
        if (!qualified?.title.includes('مؤهل ومفيش مكالمة محجوزة')) throw new Error(`the qualified buyer's nudge: ${JSON.stringify(qualified)}`);
        if (!seller?.title.includes('بايع وقف في النص')) throw new Error(`the seller's nudge: ${JSON.stringify(seller)}`);
      },
    },
    {
      // The close task asks; the person answers on the العميل tab (ضاع, اختفى), and the next run settles it. A SPAM
      // lead has no chain at all.
      name: 'lead-chain-closed-by-person',
      async run({ page }) {
        const escalation = (await tasksOf('unanswered'))[1];
        await moveBack('task', escalation.id, 'createdAt', 7 * DAY);
        await lifecycle();
        await expectKinds('unanswered', ['LEAD_NUDGE:TODO', 'LEAD_ESCALATION:TODO', 'LEAD_CLOSE:TODO'], 'seven days after the escalation');
        await openClientTab(page, 'unanswered');
        await chooseOnRecord(page, 'buyerStage', 'ضاع');
        await chooseOnRecord(page, 'lostReason', 'اختفى');
        await page.reload();
        const { buyerStage, lostReason } = await person('unanswered', 'buyerStage lostReason');
        if (buyerStage !== 'LOST' || lostReason !== 'WENT_SILENT') throw new Error(`the server holds ${buyerStage} / ${lostReason}`);
        await page.goto(`${FRONT}/objects/people`);
        await lifecycle();
        await expectKinds('unanswered', ['LEAD_NUDGE:DONE', 'LEAD_ESCALATION:DONE', 'LEAD_CLOSE:DONE'], 'after the person set ضاع');
        await makeLead('spam', { buyerStage: 'QUALIFIED', lostReason: 'SPAM' }, 10 * DAY);
        await lifecycle();
        await expectKinds('spam', [], 'a SPAM lead');
        await expectIdle('lead-chain-closed-by-person');
        await shot(page, 'lead-chain-closed-by-person');
      },
    },
    {
      // Two objections picked on a Call page stay after a reload, the API reads both, and the call is on اعتراضات.
      // A lead lost for الميزانية قليلة adds one to that column of ضاعوا ليه.
      name: 'call-objections',
      async run({ page }) {
        const lowBudget = async () => {
          await openView(page, 'people', 'ضاعوا ليه');
          await page.locator('[data-rfd-droppable-id]').first().waitFor();
          return (await gql(`{ people(filter: { lostReason: { eq: LOW_BUDGET } }) { totalCount } }`)).people.totalCount;
        };
        const callName = `مكالمة اعتراضات تجربة ${run}`;
        await makeLead('objecting', { buyerStage: 'CALL' });
        const callId = (await gql(`mutation { createCall(data: { name: ${JSON.stringify(callName)}, personId: "${ids.objecting}", outcome: NOT_INTERESTED }) { id } }`)).createCall.id;
        await page.goto(`${FRONT}/object/call/${callId}`);
        await clickRecordField(page, 'objections');
        for (const option of ['مش عايز وسيط', 'رفض العمولة']) await page.getByRole('listbox').getByText(option, { exact: true }).click();
        await page.keyboard.press('Escape');
        await page.waitForTimeout(1000);
        await page.reload();
        for (const option of ['مش عايز وسيط', 'رفض العمولة']) await expectText(page, option, `${option} on the call after a reload`);
        const { objections } = (await gql(`{ call(filter: { id: { eq: "${callId}" } }) { objections } }`)).call;
        if (JSON.stringify([...(objections ?? [])].sort()) !== JSON.stringify(['NO_MIDDLEMAN', 'REFUSED_FEE'])) throw new Error(`the server holds objections ${JSON.stringify(objections)}`);
        await openView(page, 'calls', 'اعتراضات');
        await expectText(page, callName, 'the call on اعتراضات after a reload');
        const before = await lowBudget();
        await gql(`mutation { updatePerson(id: "${ids.objecting}", data: { buyerStage: LOST, lostReason: LOW_BUDGET }) { id } }`);
        const after = await lowBudget();
        if (after !== before + 1) throw new Error(`الميزانية قليلة counts ${before} then ${after}`);
        const column = await columnOf(page, fullName('objecting'), ['الميزانية قليلة', 'اختفى', 'رفض العمولة', 'مش عايز وسيط', 'سبام']);
        if (column !== 'الميزانية قليلة') throw new Error(`the lost probe sits under ${column} on ضاعوا ليه`);
        await shot(page, 'call-objections');
      },
    },
    {
      // A: wrote at T, our call at T+3m: first reply T+3m, في ٥ دقايق, one event. B: call at T+20m: متأخر. C: a typed
      // first reply stays. D: we started it: not measured. سرعة الرد shows A and B in their columns.
      name: 'first-reply',
      async run({ page }) {
        const T = Date.now() - 60 * MIN;
        const reply = { firstMessageAt: iso(T), leadSource: 'PAGE_DM', buyerStage: 'DEAL' };
        await makeLead('replyA', reply, 61 * MIN);
        await makeLead('replyB', reply, 61 * MIN);
        await makeLead('replyC', { ...reply, firstReplyAt: iso(T + 10 * MIN) }, 61 * MIN);
        await makeLead('replyD', { firstMessageAt: iso(T), leadSource: 'DIRECT_OUTREACH', buyerStage: 'DEAL' }, 61 * MIN);
        const calls = [['replyA', 3], ['replyB', 20], ['replyC', 2], ['replyD', 1]].map(([key, minutes]) => ({
          name: `مكالمة رد تجربة ${key} ${run}`, personId: ids[key], calledAt: iso(T + minutes * MIN), outcome: 'INTERESTED',
        }));
        await gql(`mutation($data: [CallCreateInput!]!) { createCalls(data: $data) { id } }`, { data: calls });
        await lifecycle();
        const got = {};
        for (const key of ['replyA', 'replyB', 'replyC', 'replyD']) got[key] = await person(key, 'firstReplyAt replySpeed');
        const at = (ms) => (ms === null ? null : Date.parse(ms));
        const want = { replyA: [T + 3 * MIN, 'IN_5'], replyB: [T + 20 * MIN, 'LATE'], replyC: [T + 10 * MIN, 'LATE'], replyD: [null, null] };
        for (const [key, [firstReplyAt, replySpeed]] of Object.entries(want)) {
          if (at(got[key].firstReplyAt) !== firstReplyAt || got[key].replySpeed !== replySpeed) throw new Error(`${key} reads ${JSON.stringify(got[key])}, expected ${iso(firstReplyAt ?? 0)} ${replySpeed}`);
        }
        const events = await eventsAbout('replyA');
        if (events.length !== 1 || events[0].name !== `اترد عليه في 3 دقيقة: ⁨${fullName('replyA')}⁩`) throw new Error(`A's events: ${JSON.stringify(events)}`);
        await expectIdle('first-reply');
        await openView(page, 'people', 'سرعة الرد');
        const headers = ['في ٥ دقايق', 'متأخر', 'مفيش رد'];
        for (const [key, column] of [['replyA', 'في ٥ دقايق'], ['replyB', 'متأخر']]) {
          const got = await columnOf(page, fullName(key), headers);
          if (got !== column) throw new Error(`${key} sits under ${got ?? '(no card)'} on سرعة الرد, expected ${column}`);
        }
        await shot(page, 'first-reply');
      },
    },
    {
      // 250 silent probe buyers (jobs-at-scale.mjs lead-create): the first run makes 250 tasks and 250 targets in
      // creates of 200, the second writes nothing, and the worker's memory stays flat (no trigger fires).
      name: 'lead-lifecycle-scale',
      async run() {
        const scale = (...args) => execFileSync('node', [join(HERE, 'jobs-at-scale.mjs'), ...args], { encoding: 'utf8', timeout: 600_000 });
        try {
          scale('lead-create');
          const runs = [1, 2].map(() => JSON.parse(scale('run', 'lead-lifecycle').trim().split('\n').pop()));
          const [first, second] = runs;
          console.log(`     scale: ${runs.map((r) => `${r.summary.apiCalls} calls, ${r.summary.ms} ms, worker ${r.before.workerMiB} -> peak ${r.peak.workerMiB} MiB`).join('; ')}`);
          if (first.summary.written.tasks < 250 || first.summary.written.taskTargets < 250) throw new Error(`the first run wrote ${JSON.stringify(first.summary.written)}`);
          if (JSON.stringify(second.summary.written) !== JSON.stringify(ZERO)) throw new Error(`the second run wrote ${JSON.stringify(second.summary.written)}`);
          if (second.peak.workerMiB - second.before.workerMiB > 300) throw new Error(`the worker grew ${second.peak.workerMiB - second.before.workerMiB} MiB on a run that wrote nothing`);
        } finally {
          scale('lead-remove');
        }
      },
    },
    {
      name: 'cleanup-lead-lifecycle',
      async run({ page }) {
        await page.goto(`${FRONT}/objects/people`);
        const probeIds = Object.values(ids);
        await removeProbes();
        const left = await gql(`{ people(filter: { id: { in: ${JSON.stringify(probeIds)} } }) { totalCount }
          calls(filter: { personId: { in: ${JSON.stringify(probeIds)} } }) { totalCount }
          opsEvents(filter: { personId: { in: ${JSON.stringify(probeIds)} } }) { totalCount } }`);
        if (left.people.totalCount || left.calls.totalCount || left.opsEvents.totalCount) throw new Error(`probes left after cleanup: ${JSON.stringify(left)}`);
        const probeTasks = await gql(`{ taskTargets(filter: { targetPersonId: { in: ${JSON.stringify(probeIds)} } }) { edges { node { task { id deletedAt } } } } }`);
        if (probeTasks.taskTargets.edges.some((e) => e.node.task && !e.node.task.deletedAt)) throw new Error('a probe task is still live after cleanup');
        if (othersBefore !== null && (await othersOpen()) !== othersBefore) throw new Error("the steps changed other people's open lead tasks");
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};
