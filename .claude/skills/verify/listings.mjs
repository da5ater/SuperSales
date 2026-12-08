// Steps for the Desouk market objects of the alameen app (features/listings.md): Listings in Arabic, a
// Property with its four proofs, two Sightings as its price history, a Listing, the four-proofs view, the
// area price roll-up and listing freshness jobs, the workspace boundary, and cleanup. Every name is unique per run; the last step soft-deletes the probes.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const APPLE = '20202020-1c25-4d02-bf25-6aeccf7ea419';
const YCOMBINATOR = '3b8e6458-5fc1-4e63-8563-008ccddaa6db';

export const listingsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = {
    area: `منطقة تجربة ${run}`,
    property: `عقار تجربة ${run}`,
    sightings: [
      { name: `بوست تجربة أول ${run}`, price: '3000000', shown: '3m' },
      { name: `بوست تجربة تاني ${run}`, price: '5000000', shown: '5m' },
    ],
    listing: `عرض تجربة ${run}`,
    // Made through the API for the four-proofs boundary: both hold the three other proofs.
    insideLicence: `عقار داخل الرخصة تجربة ${run}`,
    reconciled: `عقار خالصة تجربة ${run}`,
    // The area price roll-up: sale prices of 20,000, 30,000 and 20,000 per m² (median 20,000), plus a rent
    // sighting and a sighting older than 180 days that would each move the median if counted.
    market: {
      area: `منطقة سعر تجربة ${run}`,
      property: `عقار سعر تجربة ${run}`,
      sightings: [
        { name: `سعر إجمالي تجربة ${run}`, dealType: 'SALE', unit: 'TOTAL', price: 2_000_000 },
        { name: `سعر للمتر تجربة ${run}`, dealType: 'SALE', unit: 'PER_M2', price: 30_000 },
        { name: `سعر للقيراط تجربة ${run}`, dealType: 'SALE', unit: 'PER_QIRAT', price: 3_500_000 },
        { name: `سعر إيجار تجربة ${run}`, dealType: 'RENT', unit: 'TOTAL', price: 9_000_000 },
        { name: `سعر قديم تجربة ${run}`, dealType: 'SALE', unit: 'PER_M2', price: 100_000, daysAgo: 200 },
      ],
      // Asking 2,600,000 on a 2,000,000 estimate: +30%, listed above market.
      listing: `عرض سعر تجربة ${run}`,
      // Controls the أعلى من السوق view must leave out: +12.3% (also a fractional gap that must read back
      // exactly), and a sold listing at +30%.
      near: `عرض سعر قريب تجربة ${run}`,
      sold: `عرض سعر مباع تجربة ${run}`,
    },
    // The freshness chain on sale and rent listings alike, every listing last confirmed `days` ago. Escalation
    // and withdrawal count from the day the job unconfirmed a listing, so the 45- and 60-day listings are only
    // unconfirmed at first; the step then moves their clock by backdating their call tasks.
    fresh: {
      unconfirm: { name: `عرض قديم تجربة ${run}`, days: 31 },
      escalate: { name: `عرض متأخر تجربة ${run}`, days: 45, unconfirmedDaysAgo: 7 },
      withdraw: { name: `عرض منسي تجربة ${run}`, days: 60, unconfirmedDaysAgo: 14 },
      rent: { name: `عرض إيجار قديم تجربة ${run}`, days: 31, dealType: 'RENT' },
      confirmed: { name: `عرض اتأكد تجربة ${run}`, days: 31 },
    },
  };
  const freshListings = Object.values(probe.fresh).map((l) => l.name);

  // GraphQL as a workspace, through a dev API key (alameen/dev/workspace-key.sh makes one if needed).
  const tokens = {};
  const graphql = async (workspaceId, query) => {
    tokens[workspaceId] ??= execFileSync(join(DEV, 'workspace-key.sh'), [workspaceId], { encoding: 'utf8' }).trim();
    const res = await fetch(`${SERVER}/graphql`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens[workspaceId]}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    const body = await res.json();
    if (body.errors?.length) throw new Error(`GraphQL as ${workspaceId}: ${body.errors.map((e) => e.message).join(' | ')}`);
    return body.data;
  };
  const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();
  // Runs one of the app's jobs now, as Apple, the way its cron would; returns the job's own summary.
  const runJob = async (name) => {
    tokens[APPLE] ??= execFileSync(join(DEV, 'workspace-key.sh'), [APPLE], { encoding: 'utf8' }).trim();
    const metadata = async (query, variables) => {
      const res = await fetch(`${SERVER}/metadata`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokens[APPLE]}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables }),
      });
      const body = await res.json();
      if (body.errors?.length) throw new Error(`metadata API: ${body.errors.map((e) => e.message).join(' | ')}`);
      return body.data;
    };
    const fn = (await metadata('{ findManyLogicFunctions { id name } }')).findManyLogicFunctions.find((f) => f.name === name);
    if (!fn) throw new Error(`no logic function ${name} in Apple: is the app installed?`);
    const { executeOneLogicFunction: result } = await metadata(
      'mutation($input: ExecuteOneLogicFunctionInput!) { executeOneLogicFunction(input: $input) { data status error } }',
      { input: { id: fn.id, payload: {} } },
    );
    if (result.status !== 'SUCCESS') throw new Error(`${name} ended ${result.status}: ${result.error?.errorMessage}`);
    console.log(`     ${name}: ${JSON.stringify(result.data)}`);
    return result.data;
  };
  const noWrites = (name, summary) => {
    const wrote = Object.entries(summary.written).filter(([, n]) => n !== 0);
    if (wrote.length) throw new Error(`a second ${name} run wrote ${wrote.map(([k, n]) => `${n} ${k}`).join(', ')}; it must write nothing`);
  };
  // The freshness probes' live tasks, found through their targets: a listing already soft-deleted (a run
  // stopped midway) still leads to its tasks.
  const probeTasks = async () => {
    const { listings } = await graphql(APPLE, `{ listings(filter: { name: { in: ${JSON.stringify(freshListings)} },
      and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }] }) { edges { node { id name } } } }`);
    const names = new Map(listings.edges.map((e) => [e.node.id, e.node.name]));
    if (!names.size) return [];
    const { taskTargets } = await graphql(APPLE, `{ taskTargets(filter: { targetListingId: { in: ${JSON.stringify([...names.keys()])} } }) {
      edges { node { targetListingId task { id title status } } } } }`);
    return taskTargets.edges.map((e) => e.node).filter((n) => n.task).map((n) => ({ listing: names.get(n.targetListingId), ...n.task }));
  };
  const idsByName = async (workspaceId, plural, name) =>
    (await graphql(workspaceId, `{ ${plural}(filter: { name: { eq: ${JSON.stringify(name)} } }) { edges { node { id } } } }`))[
      plural
    ].edges.map((e) => e.node.id);

  // Twenty mounts a field's editor on hover, so a click lands only after the pointer has rested on it.
  const sidePanelField = (page, name) => page.locator(`[id*="side-panel"][id$="-${name}"]`).first();
  const clickField = async (page, name) => {
    const field = sidePanelField(page, name);
    await field.scrollIntoViewIfNeeded();
    const box = await field.boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.waitForTimeout(300);
    await page.mouse.click(box.x + 20, box.y + box.height / 2);
  };
  const choose = async (page, name, option) => {
    await clickField(page, name);
    await page.getByRole('listbox').getByText(option, { exact: true }).click();
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
  };
  const pickRelation = async (page, name, recordName) => {
    await page.locator(`[aria-controls^="record-field-card-relation-picker:"][aria-controls*="-${name}-"]`).first().click();
    await page.keyboard.type(recordName);
    await page.getByRole('listbox').getByText(recordName, { exact: true }).click();
  };
  const createFromIndex = async (page, labelSingular, name) => {
    await page.getByRole('button', { name: `Create new ${labelSingular}` }).click();
    await page.getByPlaceholder(/الاسم|وصف/).waitFor();
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
  };
  const openMenu = async (page, label, urlPart) => {
    await page.getByText(label, { exact: true }).first().click();
    await page.waitForURL(new RegExp(`/objects/${urlPart}`));
  };
  // A table has loaded from the server when it shows a row or one of Twenty's empty states.
  const tableLoaded = (page) =>
    page.locator('[data-testid^="row-id-"]').or(page.getByText(/^Add your first|^No records matching/)).first().waitFor();
  const recordFieldText = (page, name) => page.locator(`[id^="fields-"][id$="-${name}"]`).first().innerText();
  // Waits until a record page field shows exactly `value`, else fails with what it shows.
  const expectField = async (page, name, value) => {
    const field = page.locator(`[id^="fields-"][id$="-${name}"]`).first();
    try { await field.getByText(value, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`the ${name} field shows "${(await field.count()) ? await field.innerText() : '(no such field)'}", expected ${value}`); }
  };
  const expectText = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };
  // Opens a record of the list page in the side panel on its fields tab (the panel reopens on the tab last used).
  const openInSidePanel = async (page, name) => {
    await tableLoaded(page);
    await page.getByText(name, { exact: true }).first().click();
    await page.getByRole('button', { name: /^Open/ }).waitFor();
    await page.getByText('الرئيسية', { exact: true }).last().click();
  };
  let propertyUrl;
  const openFourProofsView = async (page) => {
    await openMenu(page, 'العقارات', 'properties');
    await page.getByText('كل العقارات').first().click();
    await page.getByText('الضمانات الأربعة', { exact: true }).last().click();
    await page.waitForURL(/viewId=/);
    await page.reload();
    await expectText(page, 'الضمانات الأربعة', 'the four-proofs view is open after a reload');
  };
  // Soft-deletes the probes through the API (Twenty's own delete); safe to run twice or with nothing created.
  const removeProbes = async () => {
    const remove = async (plural, singular, names) => {
      for (const name of names) {
        for (const id of await idsByName(APPLE, plural, name)) {
          await graphql(APPLE, `mutation { delete${singular}(id: "${id}") { id } }`);
        }
      }
    };
    for (const task of await probeTasks()) await graphql(APPLE, `mutation { deleteTask(id: "${task.id}") { id } }`);
    await remove('listings', 'Listing', [probe.listing, probe.market.listing, probe.market.near, probe.market.sold, ...freshListings]);
    await remove('sightings', 'Sighting', [...probe.sightings, ...probe.market.sightings].map((s) => s.name));
    await remove('properties', 'Property', [probe.property, probe.insideLicence, probe.reconciled, probe.market.property]);
    await remove('areas', 'Area', [probe.area, probe.market.area]);
  };

  const steps = [
    {
      name: 'open-listings',
      async run({ page }) {
        for (const item of ['العروض', 'العقارات', 'الظهورات', 'المناطق']) await expectText(page, item, `side menu shows ${item}`);
        await openMenu(page, 'العروض', 'listings');
        await page.reload(); // the Arabic labels come from the server's metadata, not the client cache
        for (const header of ['الحالة', 'السعر المطلوب', 'آخر تأكيد', 'معروض من']) await expectText(page, header, `Listings table header ${header}`);
        await shot(page, 'open-listings');
      },
    },
    {
      // Areas are not prefilled (Mohamed, 2026-12-06): create one, then a Property in it with the four proofs.
      name: 'create-property',
      async run({ page }) {
        await openMenu(page, 'المناطق', 'areas');
        await createFromIndex(page, 'منطقة', probe.area);
        await expectText(page, probe.area, 'the new area in its side panel');
        await openMenu(page, 'العقارات', 'properties');
        await createFromIndex(page, 'عقار', probe.property);
        await expectText(page, probe.property, 'the new property in its side panel');
        await pickRelation(page, 'area', probe.area);
        await choose(page, 'finishing', 'لوكس');
        await choose(page, 'licenceStatus', 'خالصة التصالح');
        await choose(page, 'lift', 'شغال');
        for (const flag of ['hasElectricityMeter', 'hasWaterMeter', 'hasGasMeter', 'readyToMoveIn']) {
          await clickField(page, flag);
          await sidePanelField(page, flag).getByText('True').first().waitFor();
        }
        await page.getByRole('button', { name: /^Open/ }).click();
        await page.waitForURL(/\/object\/property\/[0-9a-f-]{36}/);
        propertyUrl = page.url();
        await page.reload(); // every value below is read back from the server
        await expectText(page, probe.area, 'the property page shows its area after a reload');
        const wanted = { finishing: 'لوكس', licenceStatus: 'خالصة التصالح', lift: 'شغال', hasElectricityMeter: 'True', hasWaterMeter: 'True', hasGasMeter: 'True', readyToMoveIn: 'True' };
        for (const [field, value] of Object.entries(wanted)) await expectField(page, field, value);
        await shot(page, 'create-property');
      },
    },
    {
      // From the Property's سجل الأسعار tab: each Add New makes a Sighting of this Property.
      name: 'add-sightings',
      async run({ page }) {
        for (const sighting of probe.sightings) {
          const add = page.getByText('Add New', { exact: true }).last();
          await add.waitFor({ state: 'visible' });
          const box = await add.boundingBox();
          await page.mouse.click(box.x + 10, box.y + box.height / 2);
          await page.getByPlaceholder('وصف').waitFor();
          await page.keyboard.type(sighting.name);
          await page.keyboard.press('Enter');
          await expectText(page, sighting.name, `side panel of ${sighting.name}`);
          await clickField(page, 'price');
          await page.getByPlaceholder('Currency').waitFor();
          await page.keyboard.type(sighting.price);
          await page.keyboard.press('Enter');
          await sidePanelField(page, 'price').getByText(sighting.shown).first().waitFor();
          await page.getByRole('button', { name: 'Close side panel' }).click();
        }
        await page.goto(propertyUrl);
        await page.reload();
        for (const sighting of probe.sightings) {
          const row = page.locator('[data-testid^="row-id-"]', { hasText: sighting.name });
          try { await row.getByText(sighting.shown, { exact: true }).waitFor({ timeout: 15000 }); }
          catch { throw new Error(`expected: price history row ${sighting.name} at ${sighting.shown} after a reload`); }
        }
        await shot(page, 'add-sightings');
      },
    },
    {
      name: 'create-listing',
      async run({ page }) {
        await openMenu(page, 'العروض', 'listings');
        await createFromIndex(page, 'عرض', probe.listing);
        await expectText(page, probe.listing, 'the new listing in its side panel');
        await pickRelation(page, 'property', probe.property);
        await page.getByRole('button', { name: /^Open/ }).click();
        await page.waitForURL(/\/object\/listing\/[0-9a-f-]{36}/);
        await page.reload();
        await expectText(page, probe.property, 'the listing page shows its property after a reload');
        const status = await recordFieldText(page, 'status');
        if (!status.includes('متاح')) throw new Error(`a new listing should be متاح, shows "${status}"`);
        await shot(page, 'create-listing');
      },
    },
    {
      // Rent changes what the listing's prices mean; papers checked records who saw which papers, and when.
      name: 'listing-rent-and-papers',
      async run({ page }) {
        await openMenu(page, 'العروض', 'listings');
        await openInSidePanel(page, probe.listing);
        await choose(page, 'dealType', 'إيجار');
        await page.getByRole('button', { name: 'Close side panel' }).click();

        await openMenu(page, 'العقارات', 'properties');
        await openInSidePanel(page, probe.property);
        await clickField(page, 'papersCheckedAt');
        // Picking a day saves and closes the picker; an Escape now would close the side panel.
        await page.locator('.react-datepicker__day--today').first().click();
        await page.locator('.react-datepicker').waitFor({ state: 'hidden' });
        await clickField(page, 'papersSeen');
        for (const paper of ['عقد مسجل', 'رخصة']) await page.getByRole('listbox').getByText(paper, { exact: true }).click();
        await page.keyboard.press('Escape');
        await page.getByRole('listbox').waitFor({ state: 'hidden' });
        await page.getByRole('button', { name: 'Close side panel' }).click();

        // Read back from the server: the record pages after a reload, then the API.
        await page.goto(propertyUrl);
        await page.reload();
        await expectText(page, probe.area, 'the property page after a reload');
        const papers = await recordFieldText(page, 'papersSeen');
        for (const paper of ['عقد مسجل', 'رخصة']) if (!papers.includes(paper)) throw new Error(`after reload papersSeen shows "${papers}", missing ${paper}`);
        const checkedAt = await recordFieldText(page, 'papersCheckedAt');
        if (!/\d/.test(checkedAt)) throw new Error(`after reload papersCheckedAt shows "${checkedAt}", expected a date`);
        await shot(page, 'listing-rent-and-papers-property');

        const [listingId] = await idsByName(APPLE, 'listings', probe.listing);
        await page.goto(`${FRONT}/object/listing/${listingId}`);
        await page.reload();
        await expectText(page, probe.property, 'the listing page after a reload');
        const dealType = await recordFieldText(page, 'dealType');
        if (!dealType.includes('إيجار')) throw new Error(`after reload dealType shows "${dealType}", expected إيجار`);
        await shot(page, 'listing-rent-and-papers-listing');

        const today = new Date().toISOString().slice(0, 10);
        const { listings, properties } = await graphql(APPLE, `{
          listings(filter: { name: { eq: ${JSON.stringify(probe.listing)} } }) { edges { node { dealType } } }
          properties(filter: { name: { eq: ${JSON.stringify(probe.property)} } }) { edges { node { papersCheckedAt papersSeen } } } }`);
        const listing = listings.edges[0].node;
        const property = properties.edges[0].node;
        if (listing.dealType !== 'RENT') throw new Error(`the API has dealType ${listing.dealType}, expected RENT`);
        if ([...(property.papersSeen ?? [])].sort().join() !== 'LICENCE,REGISTERED_CONTRACT') throw new Error(`the API has papersSeen ${property.papersSeen}`);
        // The picker sets the local day; allow the UTC date to sit a day either side of it.
        if (Math.abs(Date.parse(property.papersCheckedAt.slice(0, 10)) - Date.parse(today)) > 86400000) {
          throw new Error(`the API has papersCheckedAt ${property.papersCheckedAt}, expected about ${today}`);
        }
      },
    },
    {
      // The saved view lists the property while it has all four proofs and drops it when the lift breaks.
      name: 'four-proofs-view',
      async run({ page }) {
        const openView = () => openFourProofsView(page);
        await openView();
        await expectText(page, probe.property, 'the four-proofs view lists the probe property');
        await shot(page, 'four-proofs-view');
        await page.getByText(probe.property, { exact: true }).first().click();
        await choose(page, 'lift', 'عطلان');
        await page.getByRole('button', { name: 'Close side panel' }).click();
        await openView();
        await tableLoaded(page);
        if (await page.getByText(probe.property, { exact: true }).count()) throw new Error('the four-proofs view still lists the property with its lift عطلان');
        await shot(page, 'four-proofs-view-dropped');
      },
    },
    {
      // داخل الرخصة is not licensed (Mohamed, 2026-12-06): with the other three proofs holding, the view must
      // still drop it. A control with خالصة التصالح and the same proofs shows the view is loaded and filtering.
      name: 'four-proofs-inside-licence',
      async run({ page }) {
        const proofs = 'finishing: LUX, lift: WORKS, hasElectricityMeter: true, hasWaterMeter: true, hasGasMeter: true, readyToMoveIn: true';
        await graphql(APPLE, `mutation { createProperties(data: [
          { name: ${JSON.stringify(probe.insideLicence)}, licenceStatus: INSIDE_LICENCE, ${proofs} },
          { name: ${JSON.stringify(probe.reconciled)}, licenceStatus: RECONCILED, ${proofs} }]) { id } }`);
        await openFourProofsView(page);
        await expectText(page, probe.reconciled, 'the four-proofs view lists the خالصة التصالح control after a reload');
        if (await page.getByText(probe.insideLicence, { exact: true }).count()) throw new Error('the four-proofs view lists a property whose licence is داخل الرخصة');
        await shot(page, 'four-proofs-inside-licence');
      },
    },
    {
      // The nightly roll-up, run now: the area median per m² counts sale prices of the last 180 days in any
      // unit and nothing else; the property estimate and the listing gap follow; the second run writes nothing.
      name: 'area-price-rollup',
      async run({ page }) {
        const m = probe.market;
        const { createArea: area } = await graphql(APPLE, `mutation { createArea(data: { name: ${JSON.stringify(m.area)} }) { id } }`);
        const { createProperty: property } = await graphql(APPLE, `mutation { createProperty(data: {
          name: ${JSON.stringify(m.property)}, areaId: "${area.id}", sizeM2: 100 }) { id } }`);
        await graphql(APPLE, `mutation { createSightings(data: [${m.sightings.map((x) => `{ name: ${JSON.stringify(x.name)}, propertyId: "${property.id}",
          dealType: ${x.dealType}, priceUnit: ${x.unit}, price: { amountMicros: ${x.price * 1e6}, currencyCode: "EGP" },
          seenAt: "${daysAgo(x.daysAgo ?? 1)}" }`).join(', ')}]) { id } }`);
        const listingIds = {};
        for (const [key, asking, status] of [['listing', 2_600_000, 'AVAILABLE'], ['near', 2_246_000, 'AVAILABLE'], ['sold', 2_600_000, 'SOLD']]) {
          ({ createListing: { id: listingIds[key] } } = await graphql(APPLE, `mutation { createListing(data: { name: ${JSON.stringify(m[key])},
            propertyId: "${property.id}", dealType: SALE, status: ${status}, askingPrice: { amountMicros: ${asking * 1e6}, currencyCode: "EGP" } }) { id } }`));
        }

        await runJob('area-price-rollup');
        const read = async () => {
          const { area: a, property: p, listings: l } = await graphql(APPLE, `{
            area(filter: { id: { eq: "${area.id}" } }) { medianPricePerM2 { amountMicros } }
            property(filter: { id: { eq: "${property.id}" } }) { marketEstimate { amountMicros } }
            listings(filter: { id: { in: ${JSON.stringify(Object.values(listingIds))} } }) { edges { node { id askingGapPercent } } } }`);
          const gap = (key) => l.edges.find((e) => e.node.id === listingIds[key]).node.askingGapPercent;
          return { median: a.medianPricePerM2.amountMicros / 1e6, estimate: p.marketEstimate.amountMicros / 1e6, gap: gap('listing'), nearGap: gap('near'), soldGap: gap('sold') };
        };
        const first = await read();
        const want = { median: 20_000, estimate: 2_000_000, gap: 30, nearGap: 12.3, soldGap: 30 };
        if (JSON.stringify(first) !== JSON.stringify(want)) throw new Error(`the API has ${JSON.stringify(first)}, expected ${JSON.stringify(want)}`);

        // What a user sees, each page reloaded from the server, in Twenty's short number format.
        for (const [object, id, field, shown] of [['area', area.id, 'medianPricePerM2', '20k'], ['property', property.id, 'marketEstimate', '2m'],
          ['listing', listingIds.listing, 'askingGapPercent', '30'], ['listing', listingIds.near, 'askingGapPercent', '12.3']]) {
          await page.goto(`${FRONT}/object/${object}/${id}`);
          await page.reload();
          await expectField(page, field, shown);
          await shot(page, `area-price-rollup-${object}-${shown}`);
        }
        await openMenu(page, 'العروض', 'listings');
        await page.getByText('كل العروض').first().click();
        await page.getByText('أعلى من السوق', { exact: true }).last().click();
        await page.waitForURL(/viewId=/);
        await page.reload();
        await expectText(page, m.listing, 'the أعلى من السوق view lists the probe listing at +30% after a reload');
        for (const control of [m.near, m.sold]) {
          if (await page.getByText(control, { exact: true }).count()) throw new Error(`the أعلى من السوق view lists ${control}, which it must leave out`);
        }
        await shot(page, 'area-price-rollup-above-market');

        noWrites('area-price-rollup', await runJob('area-price-rollup'));
        const second = await read();
        if (JSON.stringify(second) !== JSON.stringify(first)) throw new Error(`a second run changed ${JSON.stringify(first)} to ${JSON.stringify(second)}`);
      },
    },
    {
      // The daily freshness job, run now. First run: every stale listing, sale or rent, however long past 30
      // days, turns UNCONFIRMED with one call task. Then the clock moves for two of them (their call tasks
      // backdated 7 and 14 days) and one is confirmed again; the second run escalates, withdraws and marks
      // the settled call tasks done. A third run changes nothing.
      name: 'listing-freshness',
      async run({ page }) {
        await graphql(APPLE, `mutation { createListings(data: [${Object.values(probe.fresh).map((l) => `{ name: ${JSON.stringify(l.name)},
          dealType: ${l.dealType ?? 'SALE'}, status: AVAILABLE, lastConfirmedAt: "${daysAgo(l.days)}" }`).join(', ')}]) { id } }`);
        const kind = (title) => (title.startsWith('اتصل بالمالك') ? 'call' : title.startsWith('العرض لسه مش متأكد') ? 'escalation' : title);
        const state = async () => {
          const { listings } = await graphql(APPLE, `{ listings(filter: { name: { in: ${JSON.stringify(freshListings)} } }) { edges { node { name status } } } }`);
          const tasks = await probeTasks();
          return Object.fromEntries(Object.entries(probe.fresh).map(([key, l]) => [key, {
            status: listings.edges.find((e) => e.node.name === l.name)?.node.status,
            tasks: tasks.filter((t) => t.listing === l.name).map((t) => `${kind(t.title)}:${t.status}`).sort(),
          }]));
        };
        const expectState = async (after, want) => {
          const got = await state();
          if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`after ${after}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
        };
        const unconfirmed = { status: 'UNCONFIRMED', tasks: ['call:TODO'] };

        await runJob('listing-freshness');
        await expectState('the first run', { unconfirm: unconfirmed, escalate: unconfirmed, withdraw: unconfirmed, rent: unconfirmed, confirmed: unconfirmed });

        const tasks = await probeTasks();
        for (const l of Object.values(probe.fresh).filter((l) => l.unconfirmedDaysAgo)) {
          const call = tasks.find((t) => t.listing === l.name && kind(t.title) === 'call');
          await graphql(APPLE, `mutation { updateTask(id: "${call.id}", data: { createdAt: "${daysAgo(l.unconfirmedDaysAgo + 1 / 24)}" }) { id } }`);
        }
        const [confirmedId] = await idsByName(APPLE, 'listings', probe.fresh.confirmed.name);
        await graphql(APPLE, `mutation { updateListing(id: "${confirmedId}", data: { status: AVAILABLE, lastConfirmedAt: "${new Date().toISOString()}" }) { id } }`);

        await runJob('listing-freshness');
        const second = {
          unconfirm: unconfirmed,
          escalate: { status: 'UNCONFIRMED', tasks: ['call:TODO', 'escalation:TODO'] },
          withdraw: { status: 'WITHDRAWN', tasks: ['call:DONE'] },
          rent: unconfirmed,
          confirmed: { status: 'AVAILABLE', tasks: ['call:DONE'] },
        };
        await expectState('the second run', second);

        // What a user sees on the listing that turned: its status and its one call task, after a reload.
        const [id] = await idsByName(APPLE, 'listings', probe.fresh.unconfirm.name);
        await page.goto(`${FRONT}/object/listing/${id}`);
        await page.reload();
        await expectText(page, probe.fresh.unconfirm.name, 'the stale listing page after a reload');
        await expectField(page, 'status', 'محتاج تأكيد');
        await page.getByText('المهام', { exact: true }).filter({ visible: true }).first().click();
        await expectText(page, `اتصل بالمالك وأكد العرض: ${probe.fresh.unconfirm.name}`, 'the call task on the listing tasks tab');
        await shot(page, 'listing-freshness');

        noWrites('listing-freshness', await runJob('listing-freshness'));
        await expectState('a third run', second);
      },
    },
    {
      // A side-effect check, not a click: the probe property exists in Apple and is invisible from YCombinator,
      // where the same object exists (the query would fail if it did not).
      name: 'workspace-boundary',
      async run() {
        const inApple = await idsByName(APPLE, 'properties', probe.property);
        const inYc = await idsByName(YCOMBINATOR, 'properties', probe.property);
        if (inApple.length !== 1) throw new Error(`Apple should have the probe property once, has ${inApple.length}`);
        if (inYc.length !== 0) throw new Error(`YCombinator sees the Apple probe property (${inYc.length})`);
        const ycTotal = (await graphql(YCOMBINATOR, '{ properties { totalCount } listings { totalCount } sightings { totalCount } areas { totalCount } }'));
        console.log(`     Apple has the probe property; YCombinator has the objects (${Object.entries(ycTotal).map(([k, v]) => `${k} ${v.totalCount}`).join(', ')}) and not the probe`);
      },
    },
    {
      // Soft-deletes the probes through the API (Twenty's own delete), then proves from the UI they are gone.
      name: 'cleanup-listings',
      async run({ page }) {
        await removeProbes();
        const leftTasks = await probeTasks();
        if (leftTasks.length) throw new Error(`the freshness probes still have ${leftTasks.length} live tasks after cleanup`);
        for (const [label, urlPart, name] of [['العروض', 'listings', probe.listing], ['العروض', 'listings', probe.fresh.unconfirm.name], ['العقارات', 'properties', probe.property], ['الظهورات', 'sightings', probe.sightings[0].name], ['المناطق', 'areas', probe.area], ['المناطق', 'areas', probe.market.area]]) {
          await page.goto(`${FRONT}/objects/${urlPart}`);
          await page.reload();
          await expectText(page, label, `${label} page after reload`);
          await tableLoaded(page);
          if (await page.getByText(name, { exact: true }).count()) throw new Error(`${name} is still listed on ${label} after delete and reload`);
        }
        await shot(page, 'cleanup-listings');
      },
    },
  ];
  // verify.mjs calls this after a failed step, so a stopped run leaves no probes behind.
  steps.cleanup = removeProbes;
  return steps;
};
