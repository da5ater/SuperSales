// Steps for مالك كلمنا, the "owner called" quick-add on the command menu (features/owner-called.md): one form makes
// the owner, the property and the listing. Each step makes its own probe (names and phones carry the run's stamp)
// and removes it; a state is proved by the server's answer (GraphQL), never by what the form showed.
import { OURS, workspaceApi } from './api.mjs';

const FIELDS = 'id name dealType status askingPrice { amountMicros currencyCode } property { id name propertyType street sizeM2 floor areaId } owner { id name { firstName lastName } sellerStage phones { primaryPhoneNumber } }';

export const ownerCalledSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, route, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const made = { listings: [], properties: [], people: [] };
  // A sample phone in the +2010999900xx block, from 90-99, which no seed row or other step uses (the seed's people
  // are 01-03, 11-15 and 68). The form step also checks nobody holds it before it saves.
  const phone = (n) => `0109999009${(Math.floor(run / 1000) + n) % 10}`;
  let probePhone = null;

  const remember = (answer) => {
    if (answer?.listingId) made.listings.push(answer.listingId);
    if (answer?.propertyId) made.properties.push(answer.propertyId);
    if (answer?.personId && !answer.reusedPerson) made.people.push(answer.personId);
  };
  const readListing = async (id) => (await gql(`{ listings(filter: { id: { eq: "${id}" } }, first: 1) { edges { node { ${FIELDS} } } } }`)).listings.edges[0]?.node ?? null;
  const peopleWithPhone = async (number) =>
    (await gql(`{ people(filter: { phones: { primaryPhoneNumber: { like: "%${number.slice(-8)}" } } }, first: 20) { edges { node { id } } } }`)).people.edges.map((e) => e.node.id);

  const removeProbes = async () => {
    const ids = [...made.listings, ...made.properties, ...made.people];
    for (const id of made.listings) await gql(`mutation { deleteListing(id: "${id}") { id } }`).catch(() => {});
    for (const id of made.properties) await gql(`mutation { deleteProperty(id: "${id}") { id } }`).catch(() => {});
    for (const id of made.people) await gql(`mutation { deletePerson(id: "${id}") { id } }`).catch(() => {});
    await removeEventsAbout(ids);
    made.listings = [];
    made.properties = [];
    made.people = [];
  };

  const openCommand = async (page, title) => {
    await page.keyboard.press('Control+k');
    await page.locator('input:focus').fill(title);
    await page.waitForFunction((text) => document.activeElement?.value === text, title);
    await page.getByText(title, { exact: true }).last().click();
  };

  const checkDirection = async (locator, expected) => {
    const actual = await locator.evaluate((element) => getComputedStyle(element).direction);
    if (actual !== expected) throw new Error(`${locator} has direction ${actual}, expected ${expected}`);
  };

  const steps = [
    {
      name: 'caller-lookup',
      async run({ page }) {
        const buyer = 'a1a00000-0000-4000-8000-000006000004';
        for (const query of ['هالة', '01099990014', '+20 10 9999 0014']) {
          const result = await route('/caller-lookup', { query });
          const match = result.matches?.find((row) => row.id === buyer);
          if (!match || match.ending !== '0014' || Object.keys(match).sort().join() !== 'ending,id,name') {
            throw new Error('Expected the sample buyer with only a masked identity');
          }
        }

        await page.goto(`${FRONT}/objects/listings`);
        await page.getByText(/\(عينة\)/).first().waitFor({ timeout: 30000 });
        await openCommand(page, 'Who’s calling?');
        const input = page.getByTestId('caller-query');
        await input.fill('٠١٠٩٩٩٩٠٠١٤');
        await page.locator('[data-testid="caller-search"]:enabled').waitFor();
        await input.press('Tab');
        const search = page.getByTestId('caller-search');
        if (!await search.evaluate((button) => button.matches(':focus-visible'))) throw new Error('Tab missed the caller search button');
        await page.keyboard.press('Enter');
        const panel = page.getByTestId('caller-panel');
        const match = panel.getByTestId('caller-match').filter({ hasText: 'هالة' });
        await match.waitFor();
        await checkDirection(panel, 'ltr');
        await checkDirection(input, 'ltr');
        await checkDirection(match.locator('bdi').filter({ hasText: '0014' }), 'ltr');
        await match.click();
        const confirm = page.getByTestId('caller-confirm');
        await confirm.waitFor();
        if (page.url().includes(buyer)) throw new Error('Opened the buyer before confirmation');
        await checkDirection(panel, 'ltr');
        await checkDirection(panel.locator('bdi').filter({ hasText: '0014' }), 'ltr');
        await shot(page, 'caller-confirm');
        await panel.getByRole('button', { name: 'Add another number for this person', exact: true }).click();
        await checkDirection(panel.getByTestId('caller-value'), 'ltr');
        await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
        await confirm.press('Enter');
        await page.waitForURL((url) => url.pathname === `/object/person/${buyer}`);
        await page.getByText(/هالة.*عينة/).first().waitFor();
      },
    },
    {
      // The form from the command menu, as a person fills it: Ctrl K, مالك كلمنا, the fields, سجّل. It lands on
      // the new listing, and the server holds the three records linked, with what was typed.
      name: 'owner-called-form',
      async run({ page }) {
        const owner = `مالك تجربة ${run}`;
        probePhone = phone(1);
        if ((await peopleWithPhone(probePhone)).length) throw new Error(`a live person already has the probe phone ${probePhone}: a probe left by a run that died? Remove it first`);
        const form = await route('/owner-called', { action: 'form' });
        const area = form.areas.find((a) => a.name.startsWith('شارع الجيش'));
        if (!area) throw new Error(`the form offers no شارع الجيش area: ${JSON.stringify(form.areas)}`);

        await page.goto(`${FRONT}/objects/listings`);
        // Ctrl K before the page has drawn opens nothing: wait for the table's rows (the sample's names).
        await page.getByText(/\(عينة\)/).first().waitFor({ timeout: 30000 });
        await openCommand(page, 'Owner called');
        const field = (name) => page.getByTestId(`owner-called-${name}`);
        await field('ownerName').waitFor({ timeout: 20000 });
        // The area choices arrive from the route after the form draws; a person picks one once they show.
        await field('areaId').locator(`option[value="${area.id}"]`).waitFor({ state: 'attached', timeout: 20000 });
        await shot(page, 'owner-called-open');
        await field('ownerName').fill(owner);
        await field('phone').fill(probePhone);
        await field('propertyType').selectOption('HOUSE');
        await field('areaId').selectOption(area.id);
        await field('street').fill(`جنب مسجد تجربة ${run}`);
        await field('sizeM2').fill('١٤٠');
        await field('floor').fill('4');
        await field('dealType').selectOption('SALE');
        await field('askingPrice').fill('1850000');
        await shot(page, 'owner-called-filled');
        await field('save').click();
        await page.waitForURL(/\/object\/listing\/[0-9a-f-]{36}/, { timeout: 30000 });
        const listingId = page.url().match(/\/object\/listing\/([0-9a-f-]{36})/)[1];
        made.listings.push(listingId);
        const listing = await readListing(listingId);
        if (!listing) throw new Error(`the page opened listing ${listingId}, which the server does not have`);
        made.properties.push(listing.property?.id);
        // Only the owner this step made: a person found by the phone (not ours) is never removed.
        const ownerName = `${listing.owner?.name?.firstName} ${listing.owner?.name?.lastName}`.trim();
        if (ownerName === owner) made.people.push(listing.owner?.id);
        const got = {
          dealType: listing.dealType,
          price: listing.askingPrice,
          type: listing.property?.propertyType,
          area: listing.property?.areaId,
          size: listing.property?.sizeM2,
          street: listing.property?.street,
          names: [listing.name, listing.property?.name],
          floor: listing.property?.floor,
          owner: `${listing.owner?.name?.firstName} ${listing.owner?.name?.lastName}`.trim(),
          stage: listing.owner?.sellerStage,
          phone: listing.owner?.phones?.primaryPhoneNumber,
        };
        const want = { dealType: 'SALE', price: { amountMicros: 1_850_000_000_000, currencyCode: 'EGP' }, type: 'HOUSE', area: area.id, size: 140, street: `جنب مسجد تجربة ${run}`,
          names: Array(2).fill(`بيت - ${area.name} - جنب مسجد تجربة ${run}`), floor: 4, owner, stage: 'CALL' };
        for (const [key, value] of Object.entries(want)) {
          if (JSON.stringify(got[key]) !== JSON.stringify(value) && !(key === 'price' && Number(got.price?.amountMicros) === value.amountMicros && got.price?.currencyCode === 'EGP')) {
            throw new Error(`the saved listing's ${key} is ${JSON.stringify(got[key])}, expected ${JSON.stringify(value)} (${JSON.stringify(got)})`);
          }
        }
        if (!String(got.phone ?? '').replace(/\D/g, '').endsWith(probePhone.slice(-10))) throw new Error(`the owner's phone is ${got.phone}, typed ${probePhone}`);
        await shot(page, 'owner-called-listing');
      },
    },
    {
      // The same owner calls about a second flat: the phone finds the person already saved (typed another way), so
      // there is still one person with that phone, now owning both listings. The salesperson seat can do it.
      name: 'owner-called-same-owner',
      async run() {
        if (!probePhone) throw new Error('needs owner-called-form first');
        const typedOtherWay = `+20 ${probePhone.slice(1, 3)} ${probePhone.slice(3)}`;
        const answer = await route('/owner-called', { action: 'save', ownerName: `مالك تجربة ${run}`, phone: typedOtherWay, propertyType: 'APARTMENT', dealType: 'RENT', askingPrice: '٥٠٠٠' }, 'agent');
        remember(answer);
        if (!answer.ok) throw new Error(`the salesperson's second save was refused: ${answer.reason}`);
        if (!answer.reusedPerson) throw new Error('the same phone made a second person');
        const people = await peopleWithPhone(probePhone);
        if (people.length !== 1) throw new Error(`${people.length} people have the probe phone, expected 1`);
        const listing = await readListing(answer.listingId);
        if (listing?.owner?.id !== people[0] || listing?.dealType !== 'RENT' || Number(listing?.askingPrice?.amountMicros) !== 5_000_000_000 || listing?.owner?.sellerStage !== 'CALL') {
          throw new Error(`the second listing is ${JSON.stringify(listing)}, expected the same owner (still CALL), RENT at 5,000 a month`);
        }
      },
    },
    {
      // What the form refuses, without writing anything: no name, a phone that is no phone, a negative price.
      name: 'owner-called-refused',
      async run() {
        const before = (await gql('{ listings(first: 1) { totalCount } }')).listings.totalCount;
        if ((await peopleWithPhone(phone(2))).length) throw new Error(`a live person already has the probe phone ${phone(2)}`);
        for (const body of [
          { ownerName: '', phone: phone(2), propertyType: 'APARTMENT', dealType: 'SALE' },
          { ownerName: `مالك تجربة ${run}`, phone: '123', propertyType: 'APARTMENT', dealType: 'SALE' },
          { ownerName: `مالك تجربة ${run}`, phone: phone(2), propertyType: 'CASTLE', dealType: 'SALE' },
          { ownerName: `مالك تجربة ${run}`, phone: phone(2), propertyType: 'APARTMENT', dealType: 'SALE', askingPrice: '-5' },
        ]) {
          const answer = await route('/owner-called', { action: 'save', ...body });
          remember(answer);
          if (answer.ok || !answer.reason) throw new Error(`${JSON.stringify(body)} was not refused with a reason: ${JSON.stringify(answer)}`);
        }
        const after = (await gql('{ listings(first: 1) { totalCount } }')).listings.totalCount;
        if (after !== before) throw new Error(`a refused save wrote listings (${before} -> ${after})`);
        if ((await peopleWithPhone(phone(2))).length) throw new Error('a refused save wrote a person');
      },
    },
    {
      name: 'cleanup-owner-called',
      async run({ page }) {
        await page.goto(`${FRONT}/objects/listings`);
        await removeProbes();
        if (probePhone && (await peopleWithPhone(probePhone)).length) throw new Error('a probe owner is still live after cleanup');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = {
  name: 'owner-called',
  order: 225,
  steps: ownerCalledSteps,
  scope: [
    { glob: 'packages/twenty-apps/alameen/src/logic-functions/caller-lookup.logic-function.ts', why: 'incoming caller search' },
    { glob: 'packages/twenty-apps/alameen/src/front-components/caller-lookup.front-component.tsx', why: 'incoming caller confirmation' },
    { glob: 'packages/twenty-apps/alameen/src/jobs/{person-merge,person-merge-run}.ts', why: 'caller lookup reviews and merges verified duplicates' },
    { glob: 'packages/twenty-apps/alameen/src/command-center/crm/merge-events.ts', why: 'the event emitted by a confirmed merge' },
    { glob: 'packages/twenty-apps/alameen/src/quick-add/**', why: 'the quick-add form and its plan' },
    { glob: 'packages/twenty-apps/alameen/src/logic-functions/owner-called.logic-function.ts', why: 'its route' },
    { glob: 'packages/twenty-apps/alameen/src/front-components/owner-called.front-component.tsx', why: 'its form' },
    { glob: 'packages/twenty-apps/alameen/src/command-menu-items/**', why: 'the command menu item that opens it' },
    { glob: 'packages/twenty-apps/alameen/src/jobs/phone.ts', why: 'the phone key that finds an owner already saved' },
  ],
};
