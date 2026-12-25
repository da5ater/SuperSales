// Steps for calls and brokers (features/brokers.md): broker likelihood from different properties per poster,
// the السماسرة view, a person's broker decision that no job overwrites, a trashed sighting and deals of ours
// left out, a second nightly run writing nothing, the office count (office-nightly), the Person role fields, a Call logged on a Person, the
// المكالمات menu, and جابه on a Listing. Probe people use phones +20109999005x; every probe name is unique per
// run and the last step soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';

const SAMPLE = { flat: 'a1a00000-0000-4000-8000-000002000001' };
const PLURAL = { Person: 'People', Property: 'Properties', Sighting: 'Sightings', Call: 'Calls', Listing: 'Listings', Company: 'Companies', GroupPost: 'GroupPosts' };
const COUNTS = 'id brokerStatus brokerLikelihood postsSeen propertiesSeen groupsSeen';

export const brokersSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  // A: three flats in three groups. B: one flat reposted in three groups. C: two flats. D: three deals of ours.
  // E: the role fields. Each person gets its own phone.
  const probes = { A: '50', B: '51', C: '52', D: '53', E: '54' };
  const name = (key) => ({ firstName: 'سمسار', lastName: `تجربة ${key} ${run}` });
  const fullName = (key) => `سمسار تجربة ${key} ${run}`;
  const call = `مكالمة تجربة ${run}`;
  const listing = `عرض جابه تجربة ${run}`;
  const office = `مكتب تجربة ${run}`;
  const ids = {};
  const sightingsOf = {};

  const { graphql, untilSaved, runJob } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const counts = async (id) => (await gql(`{ people(filter: { id: { eq: "${id}" } }) { edges { node { ${COUNTS} } } } }`)).people.edges[0]?.node;
  const expectCounts = async (key, want) => {
    const got = await counts(ids[key]);
    for (const [field, value] of Object.entries(want)) {
      if (got?.[field] !== value) throw new Error(`probe ${key}: ${field} is ${got?.[field]}, expected ${value} (${JSON.stringify(got)})`);
    }
  };

  // A probe person, and one Property and one Sighting per post: `posts` is a list of [property index, group].
  const makePoster = async (key, posts, source = 'FACEBOOK_GROUP') => {
    ids[key] = (await gql(`mutation($data: PersonCreateInput!) { createPerson(data: $data) { id } }`, {
      data: { name: name(key), phones: { primaryPhoneNumber: `10999900${probes[key]}`, primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' } },
    })).createPerson.id;
    const flats = Math.max(...posts.map(([flat]) => flat)) + 1;
    const properties = (await gql(`mutation($data: [PropertyCreateInput!]!) { createProperties(data: $data) { id } }`, {
      data: Array.from({ length: flats }, (_, i) => ({ name: `عقار سمسار تجربة ${key} ${i} ${run}`, propertyType: 'APARTMENT', sizeM2: 100 })),
    })).createProperties.map((p) => p.id);
    sightingsOf[key] = (await gql(`mutation($data: [SightingCreateInput!]!) { createSightings(data: $data) { id } }`, {
      data: posts.map(([flat, group], i) => ({
        name: `بوست سمسار تجربة ${key} ${i} ${run}`,
        propertyId: properties[flat],
        posterId: ids[key],
        source,
        dealType: 'SALE',
        postUrl: { primaryLinkUrl: `https://www.facebook.com/groups/probe${run}${group}/posts/${i}`, primaryLinkLabel: '' },
      })),
    })).createSightings.map((s) => s.id);
  };
  const brokerRecent = async () => {
    const summary = await runJob('broker-recent', { now: new Date().toISOString() });
    if (summary?.written?.people === undefined) throw new Error(`broker-recent returned ${JSON.stringify(summary)}`);
    return summary;
  };

  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  const row = (page, id) => page.locator(`[data-testid="row-id-${id}"]`);
  // Opens السماسرة through the view picker of الناس and reloads it, so the rows come from the server.
  const openBrokers = async (page) => {
    await page.getByText('الناس', { exact: true }).first().click();
    await page.waitForURL(/\/objects\/people/);
    await page.locator('[data-testid="top-bar-title"]').waitFor();
    await page.getByText(/^(All الناس|المشترين|البايعين|السماسرة)/).filter({ visible: true }).first().click();
    await page.getByText('السماسرة', { exact: true }).filter({ visible: true }).last().click();
    await page.waitForURL(/viewId=/);
    await page.reload();
    await page.locator('[data-testid^="row-id-"]').or(page.getByText(/^Add your first|^No records matching/)).first().waitFor();
  };
  const expectListed = async (page, key, listed) => {
    if (listed) {
      try { await row(page, ids[key]).first().waitFor({ state: 'visible', timeout: 15000 }); }
      catch { throw new Error(`probe ${key} is not on السماسرة after a reload`); }
    } else if (await row(page, ids[key]).count()) {
      throw new Error(`probe ${key} is on السماسرة after a reload`);
    }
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
    await recordField(page, 'brokerStatus').waitFor();
  };
  const expectRecordField = async (page, field, text) => {
    const shown = await recordField(page, field).innerText();
    if (!shown.includes(text)) throw new Error(`the field ${field} shows "${shown}" after a reload, expected ${text}`);
  };

  // Soft-deletes the probes through the API (Twenty's own delete); safe to run twice or with nothing created.
  const removeProbes = async () => {
    const remove = async (plural, singular, filter) => {
      const { [plural]: found } = await gql(`{ ${plural}(filter: ${filter}) { edges { node { id } } } }`);
      const targets = found.edges.map((e) => e.node.id);
      if (targets.length) await gql(`mutation { delete${PLURAL[singular]}(filter: { id: { in: ${JSON.stringify(targets)} } }) { id } }`);
    };
    const tag = JSON.stringify(`%تجربة%${run}`);
    await remove('calls', 'Call', `{ name: { like: ${tag} } }`);
    await remove('listings', 'Listing', `{ name: { eq: ${JSON.stringify(listing)} } }`);
    await remove('sightings', 'Sighting', `{ name: { like: ${tag} } }`);
    await remove('properties', 'Property', `{ name: { like: ${tag} } }`);
    await remove('people', 'Person', `{ name: { lastName: { like: ${tag} } } }`);
    await remove('groupPosts', 'GroupPost', `{ name: { eq: ${JSON.stringify(office)} } }`);
    await remove('companies', 'Company', `{ name: { like: ${tag} } }`);
  };

  const steps = [
    {
      // The done-when of #36: three group posts of three different flats make a likely broker.
      name: 'broker-three-properties',
      async run({ page }) {
        await makePoster('A', [[0, 1], [1, 2], [2, 3]]);
        await brokerRecent();
        await expectCounts('A', { brokerLikelihood: 'HIGH', propertiesSeen: 3, postsSeen: 3, groupsSeen: 3 });
        await openBrokers(page);
        await expectListed(page, 'A', true);
        for (const text of ['عالي', '3']) {
          try { await row(page, ids.A).getByText(text, { exact: true }).first().waitFor({ timeout: 15000 }); }
          catch { throw new Error(`probe A's row on السماسرة does not show ${text}`); }
        }
        await shot(page, 'broker-three-properties');
        await openClientTab(page, 'A');
        await page.reload();
        await page.getByText('العميل', { exact: true }).filter({ visible: true }).first().click();
        await expectRecordField(page, 'brokerLikelihood', 'عالي');
      },
    },
    {
      // A seller reposting one flat in three groups stays ضعيف and off the list.
      name: 'broker-one-property-reposted',
      async run({ page }) {
        await makePoster('B', [[0, 1], [0, 2], [0, 3]]);
        await brokerRecent();
        await expectCounts('B', { brokerLikelihood: 'LOW', propertiesSeen: 1, postsSeen: 3, groupsSeen: 3 });
        await openBrokers(page);
        await expectListed(page, 'A', true);
        await expectListed(page, 'B', false);
      },
    },
    {
      name: 'broker-medium',
      async run({ page }) {
        await makePoster('C', [[0, 1], [1, 1]]);
        await brokerRecent();
        await expectCounts('C', { brokerLikelihood: 'MEDIUM', propertiesSeen: 2, postsSeen: 2, groupsSeen: 1 });
        await openBrokers(page);
        await expectListed(page, 'A', true);
        await expectListed(page, 'C', false);
      },
    },
    {
      // A person's decision wins and no job undoes it: A, marked مش سمسار, leaves the list while still عالي;
      // B, marked سمسار, joins it while still ضعيف.
      name: 'broker-decision-kept',
      async run({ page }) {
        await openClientTab(page, 'A');
        await chooseOnRecord(page, 'brokerStatus', 'مش سمسار');
        await untilSaved('people', ids.A, 'brokerStatus', { brokerStatus: 'NOT_BROKER' });
        await page.reload();
        await page.getByText('العميل', { exact: true }).filter({ visible: true }).first().click();
        await expectRecordField(page, 'brokerStatus', 'مش سمسار');
        await brokerRecent();
        await runJob('broker-nightly');
        await expectCounts('A', { brokerStatus: 'NOT_BROKER', brokerLikelihood: 'HIGH' });
        await openClientTab(page, 'B');
        await chooseOnRecord(page, 'brokerStatus', 'سمسار');
        await untilSaved('people', ids.B, 'brokerStatus', { brokerStatus: 'BROKER' });
        await openBrokers(page);
        await expectListed(page, 'B', true);
        await expectListed(page, 'A', false);
        await expectCounts('B', { brokerStatus: 'BROKER', brokerLikelihood: 'LOW' });
        await shot(page, 'broker-decision-kept');
      },
    },
    {
      // A sighting put in the trash stops counting: A drops to two flats.
      name: 'broker-trashed-sighting',
      async run() {
        await gql(`mutation { deleteSighting(id: "${sightingsOf.A[0]}") { id } }`);
        // The five-minute job sees the trash too: a trash bumps the sighting's updatedAt.
        await brokerRecent();
        await expectCounts('A', { brokerLikelihood: 'MEDIUM', propertiesSeen: 2, postsSeen: 2 });
        await runJob('broker-nightly');
        await expectCounts('A', { brokerLikelihood: 'MEDIUM', propertiesSeen: 2, postsSeen: 2 });
      },
    },
    {
      // Our own deals say nothing about the poster: three of them give no likelihood and no counts.
      name: 'broker-our-deal',
      async run() {
        await makePoster('D', [[0, 1], [1, 2], [2, 3]], 'OUR_DEAL');
        await brokerRecent();
        await expectCounts('D', { brokerLikelihood: null, propertiesSeen: null, postsSeen: null });
      },
    },
    {
      // Every value comes from the sightings as they are: a second nightly run in a row writes nothing.
      name: 'broker-idempotent',
      async run() {
        await runJob('broker-nightly');
        const second = await runJob('broker-nightly');
        if (second.written.people !== 0) throw new Error(`a second broker-nightly in a row wrote ${second.written.people} people`);
      },
    },
    {
      // Needs broker-three-properties, broker-medium, broker-trashed-sighting and broker-our-deal first (probes A, C, D).
      // An office's ظهورات شفناها is the posts of its people by the broker rules: A (2 live posts) and C (2) make 4,
      // D's deals of ours add nothing, a second run writes nothing, and C leaving makes it 2.
      name: 'office-listings-seen',
      async run({ page }) {
        ids.office = (await gql(`mutation { createCompany(data: { name: ${JSON.stringify(office)} }) { id } }`)).createCompany.id;
        const setOffice = (key, companyId) =>
          gql(`mutation($id: UUID!, $data: PersonUpdateInput!) { updatePerson(id: $id, data: $data) { id } }`, { id: ids[key], data: { companyId } });
        const listingsSeen = async () =>
          (await gql(`{ companies(filter: { id: { eq: "${ids.office}" } }) { edges { node { listingsSeen } } } }`)).companies.edges[0].node.listingsSeen;
        const nightly = async () => {
          const summary = await runJob('office-nightly', { now: new Date().toISOString() });
          if (summary?.written?.companies === undefined) throw new Error(`office-nightly returned ${JSON.stringify(summary)}`);
          return summary;
        };
        for (const key of ['A', 'C', 'D']) await setOffice(key, ids.office);

        await nightly();
        if ((await listingsSeen()) !== 4) throw new Error(`the office holds ${await listingsSeen()}, expected 4 (A 2 + C 2, D's deals left out)`);
        await page.goto(`${FRONT}/object/company/${ids.office}`);
        await page.reload();
        // The field box renders with its label first and its value a moment later.
        try { await recordField(page, 'listingsSeen').filter({ hasText: /\b4\b/ }).waitFor({ timeout: 15000 }); }
        catch { await expectRecordField(page, 'listingsSeen', '4'); }
        const count = page.getByTestId('office-count');
        await count.press('Enter');
        await page.getByTestId(`office-item-linked-${sightingsOf.A[1]}`).getByText(fullName('A'), { exact: true }).first().waitFor();
        if (await page.locator('[data-testid^="office-item-linked-"]').count() !== 4) throw new Error('expected four linked observations');
        await shot(page, 'office-listings-seen');

        const second = await nightly();
        if (second.written.companies !== 0) throw new Error(`a second office-nightly in a row wrote ${second.written.companies} companies`);

        await setOffice('C', null);
        await nightly();
        if ((await listingsSeen()) !== 2) throw new Error(`the office holds ${await listingsSeen()} after C left, expected 2`);
        const expired = new Date(Date.now() - 366 * 86_400_000).toISOString();
        const expire = (id) => gql(`mutation { updateSighting(id: "${id}", data: { seenAt: "${expired}" }) { id } }`);
        await expire(sightingsOf.A[2]);
        await nightly();
        if ((await listingsSeen()) !== 1) throw new Error('expected one unexpired observation');

        const addPost = async (sightingId) => {
          const { createGroupPost } = await gql(`mutation($data: GroupPostCreateInput!) { createGroupPost(data: $data) { id } }`, {
            data: { name: office, officeId: ids.office, postedAt: new Date().toISOString(), label: 'LISTING', sightingId },
          });
          return createGroupPost.id;
        };
        const original = await addPost(sightingsOf.A[1]);
        await nightly();
        if ((await listingsSeen()) !== 1) throw new Error('the original and its observation counted twice');
        const direct = await addPost(null);
        await page.reload();
        await page.getByTestId('office-retry').click();
        await untilSaved('companies', ids.office, 'listingsSeen', { listingsSeen: 2 });
        await page.reload();
        await page.getByTestId('office-count').click();
        const linked = page.getByTestId(`office-item-linked-${sightingsOf.A[1]}`);
        await linked.getByTestId(`office-source-${original}`).waitFor();
        await linked.getByText(fullName('A'), { exact: true }).first().waitFor();
        const post = page.getByTestId(`office-item-direct-${direct}`);
        await post.getByText('من المكتب مباشرة', { exact: false }).waitFor();
        await post.getByText('غير معروف', { exact: false }).first().waitFor();
        if (await page.locator('[data-testid^="office-item-"]').count() !== 2) throw new Error('expected one paired and one standalone post');
        if ((await nightly()).written.companies !== 0) throw new Error('repeat recount changed the result');
        await expire(sightingsOf.A[1]);
        for (const id of [original, direct]) {
          await gql(`mutation { updateGroupPost(id: "${id}", data: { postedAt: "${expired}" }) { id } }`);
        }
        await nightly();
        if ((await listingsSeen()) !== null) throw new Error('expired observations or direct posts still count');
      },
    },
    {
      // بيسأل كتير, ساكن فين, يعرفنا؟, محتاج الفلوس قبل and سمسار؟ (وسيط معانا) set on the العميل tab survive a reload.
      name: 'person-role-fields',
      async run({ page }) {
        ids.E = (await gql(`mutation($data: PersonCreateInput!) { createPerson(data: $data) { id } }`, {
          data: { name: name('E'), phones: { primaryPhoneNumber: `10999900${probes.E}`, primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' } },
        })).createPerson.id;
        await openClientTab(page, 'E');
        await clickRecordField(page, 'asksALot');
        await chooseOnRecord(page, 'residence', 'مسافر برا');
        await chooseOnRecord(page, 'sourceWarmth', 'يعرفنا');
        await chooseOnRecord(page, 'brokerStatus', 'وسيط معانا');
        await clickRecordField(page, 'moneyNeededBy');
        // The picker opens on today's date, already typed into its input (mm/dd/yyyy), with no placeholder.
        const date = page.locator('input').filter({ visible: true }).and(page.locator('[value*="/"]')).first();
        await date.waitFor();
        await date.click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('03/15/2027');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Escape');
        await untilSaved('people', ids.E, 'asksALot residence sourceWarmth moneyNeededBy brokerStatus',
          { asksALot: true, residence: 'ABROAD', sourceWarmth: 'WARM', moneyNeededBy: '2027-03-15', brokerStatus: 'OUR_REALTOR' });
        await page.reload();
        await page.getByText('العميل', { exact: true }).filter({ visible: true }).first().click();
        await expectRecordField(page, 'residence', 'مسافر برا');
        await expectRecordField(page, 'sourceWarmth', 'يعرفنا');
        await expectRecordField(page, 'brokerStatus', 'وسيط معانا');
        await shot(page, 'person-role-fields');
      },
    },
    {
      // A call logged from A's مكالماته card: channel and outcome chosen in its side panel, on A's page after a reload.
      name: 'call-on-person',
      async run({ page }) {
        await openClientTab(page, 'A');
        await page.locator('[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-calls:"]').first().click();
        await page.getByText('Add New', { exact: true }).last().click();
        // The new call opens in the side panel with its title closed: open it, then type the summary.
        const title = page.getByPlaceholder('الخلاصة');
        if (!(await title.waitFor({ timeout: 4000 }).then(() => true, () => false))) {
          await page.getByText(/^(Untitled|بدون عنوان)$/).last().click(); // the side panel's title, after the card's chip
          await title.waitFor();
        }
        await title.fill(call);
        await page.keyboard.press('Enter');
        await expectText(page, call, 'the new call in its side panel');
        await page.getByRole('button', { name: 'Close side panel' }).click();
        const { id: callId } = await untilSaved('calls', `{ name: { eq: ${JSON.stringify(call)} } }`, 'id personId', { personId: ids.A });
        await page.goto(`${FRONT}/object/call/${callId}`);
        await chooseOnRecord(page, 'channel', 'واتساب');
        await chooseOnRecord(page, 'outcome', 'حجز معاد');
        await untilSaved('calls', callId, 'channel outcome', { channel: 'WHATSAPP', outcome: 'BOOKED' });
        await openClientTab(page, 'A');
        await page.reload();
        await page.getByText('العميل', { exact: true }).filter({ visible: true }).first().click();
        await expectText(page, call, "the call on A's مكالماته card after a reload");
        await shot(page, 'call-on-person');
      },
    },
    {
      // المكالمات sits between الناس and المكاتب, and its table lists the call with Arabic headers.
      name: 'calls-menu',
      async run({ page }) {
        const y = async (label) => (await page.getByText(label, { exact: true }).first().boundingBox())?.y;
        const [people, calls, offices] = [await y('الناس'), await y('المكالمات'), await y('المكاتب')];
        if (!(people < calls && calls < offices)) throw new Error(`the menu order is not الناس, المكالمات, المكاتب (y: ${people}, ${calls}, ${offices})`);
        await page.getByText('المكالمات', { exact: true }).first().click();
        await page.waitForURL(/\/objects\/calls/);
        await page.reload();
        await expectText(page, call, 'the call in كل المكالمات after a reload');
        for (const header of ['الخلاصة', 'العميل', 'الوسيلة', 'النتيجة']) await expectText(page, header, `the column ${header}`);
        await shot(page, 'calls-menu');
      },
    },
    {
      // جابه picked on a Listing's card is saved: the card shows the person after a reload, the API reads sourcedById.
      name: 'listing-sourced-by',
      async run({ page }) {
        const id = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(listing)}, propertyId: "${SAMPLE.flat}", dealType: SALE, status: AVAILABLE }) { id } }`)).createListing.id;
        await page.goto(`${FRONT}/object/listing/${id}`);
        await expectText(page, 'مين جاب العرض للمكتب؟', 'the listing introducer question');
        await page.locator('[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-sourcedBy:"]').first().click();
        await page.keyboard.type(fullName('E'));
        await page.getByRole('listbox').getByText(fullName('E'), { exact: true }).click();
        await untilSaved('listings', id, 'sourcedById', { sourcedById: ids.E });
        await page.reload();
        await expectText(page, fullName('E'), 'جابه shows probe E on the listing page after a reload');
        await shot(page, 'listing-sourced-by');
      },
    },
    {
      name: 'cleanup-brokers',
      async run({ page }) {
        // Leave the probes' pages first: a page still holding the call would refetch it after the delete.
        await page.goto(`${FRONT}/objects/people`);
        await page.reload();
        await removeProbes();
        const left = await gql(`{ people(filter: { name: { lastName: { like: ${JSON.stringify(`%${run}`)} } } }) { totalCount } calls(filter: { name: { eq: ${JSON.stringify(call)} } }) { totalCount } companies(filter: { name: { eq: ${JSON.stringify(office)} } }) { totalCount } }`);
        const { groupPosts } = await gql(`{ groupPosts(filter: { name: { eq: ${JSON.stringify(office)} } }) { totalCount } }`);
        if (groupPosts.totalCount) throw new Error('direct office post still live');
        if (left.people.totalCount || left.calls.totalCount || left.companies.totalCount) throw new Error(`probes still live after cleanup: ${JSON.stringify(left)}`);
        await openBrokers(page);
        for (const key of ['A', 'B']) await expectListed(page, key, false);
        await shot(page, 'cleanup-brokers');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'brokers', order: 80, steps: brokersSteps };
