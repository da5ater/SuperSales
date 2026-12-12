// Steps for the nurture list (features/nurture.md): owners and past clients with no contact in NURTURE_DAYS (30 on
// the dev stack) show on تواصل شهري on الناس, an answered call takes them off, an unanswered one does not, and a
// person who becomes a broker leaves the group. Every run is the nurture job at the real clock; time passing is
// simulated by making probes with an old createdAt. Probes' names end in the run's stamp, phones +20109999007x;
// the last step soft-deletes them, their calls and their events.
import { OURS, workspaceApi } from './api.mjs';

const DAY = 86_400_000;
const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const VIEW = 'تواصل شهري';

export const nurtureSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const ids = {};
  let phone = 70;

  const iso = (ms) => new Date(ms).toISOString();
  const fullName = (key) => `مالك تجربة ${key} ${run}`;
  const makePerson = async (key, data, ago) => {
    ids[key] = (await gql(`mutation($data: PersonCreateInput!) { createPerson(data: $data) { id createdAt } }`, {
      data: {
        name: { firstName: 'مالك', lastName: `تجربة ${key} ${run}` },
        phones: { primaryPhoneNumber: `10999900${phone++}`, primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' },
        createdAt: iso(Date.now() - ago),
        ...data,
      },
    })).createPerson.id;
  };
  const marks = async (key) => (await gql(`{ person(filter: { id: { eq: "${ids[key]}" } }) { createdAt nurtureGroup lastContactAt nurtureDueAt } }`)).person;
  const nurture = async () => {
    const summary = await runJob('nurture', {});
    if (!summary?.written || summary.read.days !== 30) throw new Error(`nurture returned ${JSON.stringify(summary)}`);
    return summary;
  };
  const expectIdle = async (what) => {
    const { written } = await nurture();
    if (written.people !== 0) throw new Error(`${what}: a second run wrote ${JSON.stringify(written)}`);
  };
  const expectMarks = async (key, want, what) => {
    const got = await marks(key);
    const at = (value) => (value === null ? null : Date.parse(value));
    const due = want.dueFrom === undefined ? null : at(want.dueFrom === 'createdAt' ? got.createdAt : want.dueFrom) + 30 * DAY;
    const ok = got.nurtureGroup === want.group && at(got.lastContactAt) === at(want.lastContactAt ?? null) && at(got.nurtureDueAt) === due;
    if (!ok) throw new Error(`${what}: probe ${key} reads ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  };
  // Opens تواصل شهري through the view picker and reloads it, so the rows are the server's.
  const openView = async (page) => {
    await page.goto(`${FRONT}/objects/people`);
    await page.locator('[aria-controls*="view-picker"]').filter({ visible: true }).first().click();
    await page.getByText(VIEW, { exact: true }).filter({ visible: true }).last().click();
    await page.waitForURL(/viewId=/);
    await page.reload();
    await page.getByText(VIEW, { exact: true }).filter({ visible: true }).first().waitFor();
  };
  const shown = async (page, key) => {
    try {
      await page.getByText(fullName(key), { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15000 });
      return true;
    } catch {
      return false;
    }
  };
  // Read only after a probe that must show has shown, so the table has loaded.
  const absent = async (page, key) => (await page.getByText(fullName(key), { exact: true }).filter({ visible: true }).count()) === 0;

  const removeProbes = async () => {
    const people = (await gql(`{ people(filter: { name: { lastName: { like: ${JSON.stringify(`%${run}`)} } }, ${ANY_STATE} }) { edges { node { id } } } }`)).people.edges.map((e) => e.node.id);
    if (!people.length) return;
    const list = JSON.stringify(people);
    await gql(`mutation { deleteCalls(filter: { personId: { in: ${list} } }) { id } }`);
    await gql(`mutation { deletePeople(filter: { id: { in: ${list} } }) { id } }`);
    await removeEventsAbout(people);
  };

  const steps = [
    {
      // An owner (seller ضاع) added 40 days ago with no contact is due from day 30 and shows on تواصل شهري; a past
      // client (buyer at صفقة) called 5 days ago is marked but not due; a broker and a plain buyer are not marked.
      // The next run writes nothing.
      name: 'nurture-due',
      async run({ page }) {
        await makePerson('owner', { sellerStage: 'LOST' }, 40 * DAY);
        await makePerson('client', { buyerStage: 'DEAL' }, 40 * DAY);
        await makePerson('broker', { sellerStage: 'LISTED', brokerStatus: 'BROKER' }, 40 * DAY);
        await makePerson('buyer', { buyerStage: 'STARTED' }, 40 * DAY);
        const calledAt = iso(Date.now() - 5 * DAY);
        await gql(`mutation { createCall(data: { name: ${JSON.stringify(`مكالمة تجربة ${run}`)}, personId: "${ids.client}", calledAt: "${calledAt}", outcome: INTERESTED }) { id } }`);
        const { written } = await nurture();
        if (written.people < 2) throw new Error(`the first run wrote ${JSON.stringify(written)}`);
        await expectMarks('owner', { group: 'OWNER', dueFrom: 'createdAt' }, 'owner');
        await expectMarks('client', { group: 'PAST_CLIENT', lastContactAt: calledAt, dueFrom: calledAt }, 'past client');
        await expectMarks('broker', { group: null }, 'broker');
        await expectMarks('buyer', { group: null }, 'buyer');
        await expectIdle('nurture-due');
        await openView(page);
        if (!(await shown(page, 'owner'))) throw new Error(`the owner probe is not on ${VIEW} after a reload`);
        for (const key of ['client', 'broker', 'buyer']) if (!(await absent(page, key))) throw new Error(`probe ${key} is on ${VIEW}`);
        const row = page.locator('tr', { hasText: fullName('owner') }).first();
        if (!(await row.innerText()).includes('مالك')) throw new Error(`the owner's row does not say مالك: ${await row.innerText()}`);
        await shot(page, 'nurture-due');
      },
    },
    {
      // An unanswered call leaves the owner due; an answered one dates the last contact and takes them off the list,
      // while a second due owner stays (it also proves the table loaded before the absence is read).
      name: 'nurture-call-resets',
      async run({ page }) {
        await makePerson('other', { sellerStage: 'LOST' }, 40 * DAY);
        await gql(`mutation { createCall(data: { name: ${JSON.stringify(`مكالمة مردش تجربة ${run}`)}, personId: "${ids.owner}", outcome: NO_ANSWER }) { id } }`);
        await nurture();
        await expectMarks('owner', { group: 'OWNER', dueFrom: 'createdAt' }, 'after an unanswered call');
        const call = (await gql(`mutation { createCall(data: { name: ${JSON.stringify(`مكالمة ردت تجربة ${run}`)}, personId: "${ids.owner}", outcome: INTERESTED }) { id calledAt } }`)).createCall;
        await nurture();
        await expectMarks('owner', { group: 'OWNER', lastContactAt: call.calledAt, dueFrom: call.calledAt }, 'after an answered call');
        await openView(page);
        if (!(await shown(page, 'other'))) throw new Error(`the second owner is not on ${VIEW}`);
        if (!(await absent(page, 'owner'))) throw new Error(`the owner is still on ${VIEW} after an answered call`);
        await shot(page, 'nurture-call-resets');
      },
    },
    {
      // A person marked سمسار leaves the group: the job clears all three fields.
      name: 'nurture-leaves-group',
      async run() {
        await gql(`mutation { updatePerson(id: "${ids.owner}", data: { brokerStatus: BROKER }) { id } }`);
        await nurture();
        await expectMarks('owner', { group: null }, 'after becoming a broker');
        await expectIdle('nurture-leaves-group');
      },
    },
    {
      name: 'cleanup-nurture',
      async run() {
        const probeIds = Object.values(ids);
        await removeProbes();
        const left = await gql(`{ people(filter: { id: { in: ${JSON.stringify(probeIds)} } }) { totalCount }
          calls(filter: { personId: { in: ${JSON.stringify(probeIds)} } }) { totalCount } }`);
        if (left.people.totalCount || left.calls.totalCount) throw new Error(`probes left after cleanup: ${JSON.stringify(left)}`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};
