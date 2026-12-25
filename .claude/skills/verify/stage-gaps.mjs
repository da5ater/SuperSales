// Steps for what a person's stage still needs and the Vivia checklist as progress (features/stage-gaps.md,
// B16 slice 5): Person.stageMissing from the stage-gaps triggers and its nightly run, Listing.viviaProgress from
// listing-readiness, and the العميل tab chips. A state is proved by the server's answer (GraphQL); one step reads
// the page. Probes carry the run's stamp, phone +201099990086; cleanup soft-deletes them and their events.
import { OURS, workspaceApi } from './api.mjs';
import { openTab } from './tabs.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const CHECKLIST_LENGTH = 16;

export const stageGapsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, untilSaved, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const buyer = { first: 'مشتري ناقص', last: `تجربة ${run}` };
  const probe = { buyer: `${buyer.first} ${buyer.last}`, listing: `عرض تقدم فيفيا تجربة ${run}` };
  const ids = { buyer: null, wish: null, listing: null };

  const missingOf = async () => (await gql(`{ person(filter: { id: { eq: "${ids.buyer}" } }) { stageMissing } }`)).person.stageMissing ?? [];
  const waitForMissing = (what, want) =>
    untilSaved('people', ids.buyer, 'stageMissing', (person) => JSON.stringify([...(person?.stageMissing ?? [])].sort()) === JSON.stringify([...want].sort()), { seconds: 60 }).catch(
      (error) => {
        throw new Error(`${what}: ${error.message}`);
      },
    );

  const removeProbes = async () => {
    const found = async (plural, filter) => (await gql(`{ ${plural}(filter: ${filter}, first: 200) { edges { node { id } } } }`))[plural].edges.map((e) => e.node.id);
    const people = await found('people', `{ name: { firstName: { eq: ${JSON.stringify(buyer.first)} }, lastName: { eq: ${JSON.stringify(buyer.last)} } }, ${ANY_STATE} }`);
    const wishes = people.length ? await found('wishes', `{ buyerId: { in: ${JSON.stringify(people)} }, ${ANY_STATE} }`) : [];
    const listings = await found('listings', `{ name: { eq: ${JSON.stringify(probe.listing)} }, ${ANY_STATE} }`);
    if (wishes.length) await gql(`mutation { deleteWishes(filter: { id: { in: ${JSON.stringify(wishes)} } }) { id } }`);
    if (listings.length) await gql(`mutation { deleteListings(filter: { id: { in: ${JSON.stringify(listings)} } }) { id } }`);
    if (people.length) await gql(`mutation { deletePeople(filter: { id: { in: ${JSON.stringify(people)} } }) { id } }`);
    await removeEventsAbout([...people, ...wishes, ...listings]);
  };

  const steps = [
    {
      // A buyer moved to مؤهل with a phone and nothing else lacks the budget, the money and a wish (the stage's
      // list less what the probe has). The stage edit alone starts the run: the person is made without one.
      name: 'stage-gaps-lacks',
      async run() {
        ids.buyer = (await gql(`mutation($data: PersonCreateInput!) { createPerson(data: $data) { id } }`, {
          data: {
            name: { firstName: buyer.first, lastName: buyer.last },
            phones: { primaryPhoneNumber: '1099990086', primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' },
            leadSource: 'POST',
          },
        })).createPerson.id;
        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: { buyerStage: QUALIFIED }) { id } }`);
        await waitForMissing('a qualified buyer with a phone and a source and nothing else', ['BUDGET', 'MONEY_READINESS', 'WISH']);
      },
    },
    {
      // A wish, its budget and the money each take their item off through the triggers alone: the wish is the
      // Wish.buyer trigger, the budget a Wish.budgetMax edit (the seller's priceWanted is not what a buyer's
      // budget is). A second nightly run then writes nothing for this probe.
      name: 'stage-gaps-fills',
      async run() {
        ids.wish = (await gql(`mutation { createWish(data: { name: ${JSON.stringify(`طلب ناقص تجربة ${run}`)}, buyerId: "${ids.buyer}", dealType: SALE, status: ACTIVE }) { id } }`)).createWish.id;
        await waitForMissing('the buyer after a wish', ['BUDGET', 'MONEY_READINESS']);
        await gql(`mutation { updateWish(id: "${ids.wish}", data: { budgetMax: { amountMicros: 2500000000000, currencyCode: "EGP" } }) { id } }`);
        await waitForMissing('the buyer after a budget', ['MONEY_READINESS']);
        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: { moneyReadiness: READY }) { id } }`);
        await waitForMissing('the buyer with everything the stage needs', []);

        await runJob('stage-gaps');
        const again = await runJob('stage-gaps');
        if (again.written !== 0) throw new Error(`a second nightly stage-gaps run wrote ${again.written} person(s); it must write nothing`);
        if ((await missingOf()).length) throw new Error('the nightly run put back what the triggers had settled');
      },
    },
    {
      // Moved to ضاع the stage needs only the reason; both stage lists empty, nothing at all.
      name: 'stage-gaps-lost-and-none',
      async run() {
        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: { buyerStage: LOST }) { id } }`);
        await waitForMissing('a lost buyer with no reason', ['LOST_REASON']);
        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: { buyerStage: null }) { id } }`);
        await waitForMissing('a person on neither board', []);
        await gql(`mutation { updatePerson(id: "${ids.buyer}", data: { buyerStage: QUALIFIED, moneyReadiness: null }) { id } }`);
        await waitForMissing('the buyer back on مؤهل without the money', ['MONEY_READINESS']);
      },
    },
    {
      // Vivia's checklist as a share: a listing with no property and a price lacks fifteen of the sixteen items
      // less what it has; listing-readiness stores (16 - missing) / 16 beside viviaMissing, in one update.
      name: 'listing-progress',
      async run() {
        ids.listing = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(probe.listing)},
          askingPrice: { amountMicros: 1500000000000, currencyCode: "EGP" } }) { id } }`)).createListing.id;
        const read = async () => (await gql(`{ listing(filter: { id: { eq: "${ids.listing}" } }) { viviaMissing viviaProgress } }`)).listing;
        const progressOf = (row) => (CHECKLIST_LENGTH - (row.viviaMissing ?? []).length) / CHECKLIST_LENGTH;
        const settled = (row) => row.viviaProgress !== null && (row.viviaMissing ?? []).length > 0 && Math.abs(row.viviaProgress - progressOf(row)) < 1e-9;

        // The first run after an upgrade writes every listing's progress, so it may write many; the probe's own
        // value is what it must get right. Only the second run, with everything stored, must write nothing.
        await runJob('listing-readiness');
        const row = await untilSaved('listings', ids.listing, 'viviaMissing viviaProgress', settled, { seconds: 60 });
        if (row.viviaProgress <= 0 || row.viviaProgress >= 1) throw new Error(`the probe's progress is ${row.viviaProgress}, expected between 0 and 1 (${JSON.stringify(row)})`);
        const again = await runJob('listing-readiness');
        if (again.written !== 0) throw new Error(`a second readiness run rewrote ${again.written} listing(s) whose progress was already stored`);
      },
    },
    {
      // What a salesperson sees: the buyer's العميل tab shows ناقص للمرحلة with the chip for what is missing.
      name: 'stage-gaps-chips-on-page',
      async run({ page }) {
        await waitForMissing('the buyer before the page opens', ['MONEY_READINESS']);
        await page.goto(`${FRONT}/object/person/${ids.buyer}`);
        await openTab(page, 'Client', { shows: page.getByText('Missing for stage', { exact: true }).filter({ visible: true }).first() });
        try {
          await page.getByText('Funds readiness missing', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 20000 });
        } catch {
          throw new Error('expected: the chip ناقص جاهزية الفلوس under ناقص للمرحلة on the buyer\'s العميل tab');
        }
        if (await page.getByText('Budget missing', { exact: true }).filter({ visible: true }).count()) throw new Error('the page still shows Budget missing for a buyer with a budget');
        await shot(page, 'stage-gaps-chips');
      },
    },
    {
      name: 'cleanup-stage-gaps',
      async run() {
        await removeProbes();
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = {
  name: 'stage-gaps',
  order: 235,
  steps: stageGapsSteps,
  scope: [
    { glob: 'packages/twenty-apps/alameen/src/fields/stage-requirements.ts', why: 'what each stage needs' },
    { glob: 'packages/twenty-apps/alameen/src/fields/person-stage-missing.field.ts', why: 'the field it fills' },
    { glob: 'packages/twenty-apps/alameen/src/fields/vivia-progress-on-listing.field.ts', why: 'the checklist progress field' },
    { glob: 'packages/twenty-apps/alameen/src/jobs/stage-gaps-run.ts', why: 'the job that fills it' },
    { glob: 'packages/twenty-apps/alameen/src/logic-functions/stage-gaps*.logic-function.ts', why: 'its triggers and nightly run' },
    { glob: 'packages/twenty-apps/alameen/src/views/people-missing-data.view.ts', why: 'the ناقصهم بيانات view' },
  ],
};
