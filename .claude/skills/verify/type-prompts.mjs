import assert from 'node:assert/strict';

import { OURS, untilServer, workspaceApi } from './api.mjs';

export const typePromptSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const run = Date.now();
  const name = JSON.stringify(`Verify property details ${run}`);
  const detail = `Door width ${run}`;
  const rejected = `Door colour ${run}`;
  const question = `How wide is the entrance ${run}?`;
  const questionFilter = `{ name: { in: ${JSON.stringify([detail, rejected])} } }`;
  const probeFilter = `{ name: { eq: ${name} } }`;
  const records = () => gql(`{
    listings(filter: ${probeFilter}) { edges { node { id } } }
    properties(filter: ${probeFilter}) { edges { node { id } } }
    typeQuestions(filter: ${questionFilter}) { edges { node { id } } }
  }`);
  const cleanup = async () => {
    const rows = await records();
    const ids = Object.values(rows).flatMap(({ edges }) => edges.map(({ node }) => node.id));
    if (!ids.length) return;
    const listings = rows.listings.edges.map(({ node }) => node.id);
    if (listings.length) {
      const { deleteMatches } = await gql(`mutation { deleteMatches(filter: { listingId: { in: ${JSON.stringify(listings)} } }) { id } }`);
      ids.push(...deleteMatches.map(({ id }) => id));
    }
    await gql(`mutation {
      deleteTypeQuestions(filter: ${questionFilter}) { id }
      deleteListings(filter: ${probeFilter}) { id }
      deleteProperties(filter: ${probeFilter}) { id }
    }`);
    await removeEventsAbout(ids);
    assert.ok(Object.values(await records()).every(({ edges }) => !edges.length), 'type prompt probes remain');
  };

  const steps = [
    {
      name: 'type-prompts',
      async run({ page }) {
        const { createProperty: property } = await gql(`mutation { createProperty(data: { name: ${name}, propertyType: APARTMENT, rooms: 3 }) { id } }`);
        const { createListing: listing } = await gql(`mutation { createListing(data: { name: ${name}, propertyId: "${property.id}" }) { id } }`);
        const panel = page.getByTestId(`listing-repair-${listing.id}`);
        const field = (key) => panel.getByTestId(`repair-${key}`);
        const button = (label) => panel.getByRole('button', { name: label, exact: true });
        const open = async () => {
          await page.goto(`${FRONT}/object/listing/${listing.id}`);
          await page.reload();
          await page.getByRole('tab', { name: 'Vivia', exact: true }).or(page.getByText('Vivia', { exact: true })).filter({ visible: true }).first().click();
          await button('Review repeated objections').waitFor();
          for (const control of [field('progressive'), field('propertyType'), button('Review repeated objections')]) {
            assert.equal(await control.evaluate((element) => getComputedStyle(element).direction), 'ltr');
          }
        };
        const fields = async (...expected) => {
          const displayed = await panel.locator('input[data-testid^="repair-"]').evaluateAll((inputs) => inputs.map((input) => input.dataset.testid));
          assert.deepEqual(displayed.sort(), expected.map((key) => `repair-${key}`).sort());
        };
        const switchTo = async (type, first) => {
          await field('propertyType').selectOption(type);
          await field('save').click();
          await field(first).waitFor();
          await button('Review repeated objections').waitFor();
          assert.equal(await field('propertyType').inputValue(), type);
        };
        const saved = async () => (await gql(`{ property(filter: { id: { eq: "${property.id}" } }) {
          propertyType floor rooms frontage irrigation
        } }`)).property;

        await open();
        await fields('floor', 'rooms');
        assert.equal(await field('floor').inputValue(), '');
        await field('progressive').click();
        await field('rooms').waitFor({ state: 'hidden' });
        await fields('floor');
        await field('floor').fill('9');
        await field('save').waitFor();
        await field('floor').press('Escape');
        await field('save').waitFor({ state: 'hidden' });
        assert.equal(await field('floor').inputValue(), '');
        assert.equal((await saved()).floor, null);
        await field('floor').fill('٠');
        await field('save').waitFor();
        await field('floor').press('Enter');
        await panel.getByText('Type details complete', { exact: true }).waitFor();
        await field('progressive').click();
        await field('rooms').waitFor();
        await switchTo('SHOP', 'frontage');
        await fields('floor', 'frontage', 'permittedUse');
        await field('frontage').fill('6 m');
        await field('save').click();
        await untilServer('shop frontage and original rooms', saved, { propertyType: 'SHOP', floor: 0, rooms: 3, frontage: '6 m' });
        await field('save').waitFor({ state: 'hidden' });
        await shot(page, 'type-prompts-shop');

        await button('Review repeated objections').click();
        const example = async (topic, ref, note) => {
          await panel.getByLabel('Missing detail', { exact: true }).fill(topic);
          await panel.getByLabel('Original reference').fill(ref);
          await panel.getByLabel('Objection or call summary').fill(note);
          await button('Add example').click();
        };
        const answer = panel.getByLabel(question, { exact: true });
        const proposal = panel.getByLabel('Proposed question', { exact: true });
        await example(detail, 'مكالمة', 'Will the cart fit?');
        await panel.getByText('Will the cart fit?', { exact: true }).waitFor();
        await panel.getByText('مكالمة', { exact: true }).waitFor();
        await example(detail, 'مكالمة', 'Repost of the cart question');
        await panel.getByText('Already recorded. A repost does not count twice.', { exact: true }).waitFor();
        assert.equal(await proposal.count(), 0);
        await button('Call').click();
        await example(detail, 'call-1', 'How wide is the shop door?');
        await proposal.waitFor();
        await panel.getByText('How wide is the shop door?', { exact: true }).waitFor();
        await proposal.fill(question);
        await button('Save edit').click();
        await button('Approve for this type').and(panel.locator('button:enabled')).waitFor();
        await button('Close objections').click();
        await proposal.waitFor({ state: 'hidden' });
        assert.equal(await answer.count(), 0);
        await open();
        assert.equal(await answer.count(), 0);
        await button('Review repeated objections').click();
        assert.equal(await proposal.inputValue(), question);
        await button('Approve for this type').click();
        assert.equal(await answer.inputValue(), '');
        await answer.fill('2 metres');
        await button('Save answer').click();
        await untilServer('the review and its answer', async () => (await records()).typeQuestions.edges.length, 2);
        await button('Call').click();
        await example(rejected, 'call-2', 'What colour is the door?');
        await panel.getByText('What colour is the door?', { exact: true }).waitFor();
        await button('Facebook').click();
        await example(rejected, 'post-2', 'Is it painted?');
        await button('Dismiss proposal').click();
        await panel.getByText(/Dismissed/).waitFor();
        await shot(page, 'type-prompts-review');
        await switchTo('APARTMENT', 'rooms');
        await fields('floor', 'rooms');
        assert.equal(await answer.count(), 0);
        assert.equal(await field('floor').inputValue(), '0');
        assert.equal(await field('rooms').inputValue(), '3');
        await switchTo('AGRICULTURAL_LAND', 'irrigation');
        await fields('irrigation', 'roadAccess');
        assert.equal(await answer.count(), 0);
        assert.equal(await field('irrigation').inputValue(), '');
        await shot(page, 'type-prompts-farmland');
        await switchTo('SHOP', 'frontage');
        await open();
        assert.equal(await answer.inputValue(), '2 metres');
        assert.equal(await panel.getByLabel(`${rejected}?`, { exact: true }).count(), 0);
        assert.equal(await field('frontage').inputValue(), '6 m');
        await button('Review repeated objections').click();
        for (const text of ['Will the cart fit?', 'How wide is the shop door?']) await panel.getByText(text, { exact: true }).waitFor();
        await panel.getByText(/Dismissed/).waitFor();
      },
    },
    { name: 'cleanup-type-prompts', run: cleanup },
  ];
  steps.cleanup = cleanup;
  return steps;
};

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'type-prompts', order: 161, steps: typePromptSteps,
  scope: [
    { glob: `${src}/objects/{property,type-question}.object.ts`, why: 'type-specific details and reviews' },
    { glob: `${src}/page-layouts/type-question-record-page.page-layout.ts`, why: 'review metadata' },
    { glob: `${src}/fields/{property-types,type-facts,finishings}.ts`, why: 'property choices and applicable facts' },
    { glob: `${src}/front-components/{listing-repair,listing-questions,type-questions}.tsx`, why: 'editing and objection review' },
    { glob: `${src}/front-components/{app-route,serialized-value,use-office-language}.ts`, why: 'saving input in the renderer' },
    { glob: `${src}/logic-functions/{listing-repair,type-questions}.logic-function.ts`, why: 'authenticated actions' },
    { glob: `${src}/vivia/**`, why: 'readiness, evidence and answer rules' },
    { glob: `${src}/jobs/{freshness,readiness-run,market,match}.ts`, why: 'saved checklist and gap choices' },
  ],
};
