// Steps for the Desouk market objects of the alameen app (features/listings.md): Listings, a
// Property with its four proofs, two Sightings as its price history, a Listing, the four-proofs view, the
// area price roll-up and listing freshness jobs, the workspace boundary, and cleanup. Every name is unique per run; the last step soft-deletes the probes.
import { sampleId } from '../../../alameen/dev/sample-id.mjs';
import { OURS, TEST, workspaceApi } from './api.mjs';
import { newRecord } from './new-record.mjs';
import { openTab } from './tabs.mjs';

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

  const { graphql, untilSaved, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const byName = (name) => `{ name: { eq: ${JSON.stringify(name)} } }`;
  const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();
  const noWrites = (name, summary) => {
    const wrote = Object.entries(summary.written).filter(([, n]) => n !== 0);
    if (wrote.length) throw new Error(`a second ${name} run wrote ${wrote.map(([k, n]) => `${n} ${k}`).join(', ')}; it must write nothing`);
  };
  // The freshness probes' live tasks, found through their targets: a listing already soft-deleted (a run
  // stopped midway) still leads to its tasks.
  const probeTasks = async () => {
    const { listings } = await graphql(OURS, `{ listings(filter: { name: { in: ${JSON.stringify(freshListings)} },
      and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }] }) { edges { node { id name } } } }`);
    const names = new Map(listings.edges.map((e) => [e.node.id, e.node.name]));
    if (!names.size) return [];
    const { taskTargets } = await graphql(OURS, `{ taskTargets(filter: { targetListingId: { in: ${JSON.stringify([...names.keys()])} } }) {
      edges { node { targetListingId task { id title status } } } } }`);
    return taskTargets.edges.map((e) => e.node).filter((n) => n.task).map((n) => ({ listing: names.get(n.targetListingId), ...n.task }));
  };
  const idsByName = async (workspaceId, plural, name) =>
    (await graphql(workspaceId, `{ ${plural}(filter: { name: { eq: ${JSON.stringify(name)} } }) { edges { node { id } } } }`))[
      plural
    ].edges.map((e) => e.node.id);

  // Twenty mounts a field's editor on hover, so a click lands only after the pointer has rested on it.
  const sidePanelField = (page, name) => page.locator(`[id*="side-panel"][id$="-${name}"]`).filter({ visible: true }).first();
  const clickField = async (page, name) => {
    const field = sidePanelField(page, name);
    const position = { x: 20, y: 12 };
    await field.hover({ position });
    await page.waitForTimeout(300);
    await field.click({ position });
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
    await newRecord(page, () => page.getByRole('button', { name: `Create new ${labelSingular}` }).click());
    await page.getByPlaceholder(/Name|Description/).waitFor();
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
  // A record's name in its table row. A truncated name also shows in a hover tooltip; under load that tooltip
  // was the first match, and a click on it was blocked by the next tooltip until the step timed out.
  const rowName = (page, name) => page.locator('[data-testid^="row-id-"]').getByText(name, { exact: true }).first();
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
  // Opens a record of the list page in the side panel on its first tab (the panel reopens on the tab last used).
  const openInSidePanel = async (page, name, firstTab, showsField) => {
    await tableLoaded(page);
    await rowName(page, name).click();
    await page.getByRole('button', { name: /^Open/ }).waitFor();
    await openTab(page, firstTab, { shows: sidePanelField(page, showsField) });
  };
  const checkComparisonFilters = async (page, panel) => {
    const expectSelection = async (selected) => {
      for (const label of ['All', 'Similar properties', 'Excluded records']) {
        const name = label === selected ? `${label}, currently selected` : label;
        await panel.getByRole('button', { name, exact: true }).waitFor();
      }
    };
    await expectSelection('All');
    const similar = panel.getByText('Similar properties', { exact: true });
    await similar.dblclick();
    await expectSelection('Similar properties');
    const list = panel.getByTestId('comparison-list');
    await list.getByText('No records for this filter.', { exact: true }).waitFor();
    await similar.press('Tab');
    await page.keyboard.press('Space');
    await expectSelection('Excluded records');
    const subject = list.getByRole('button', { name: /شقة ١٢٠ متر - وسط البلد/ });
    await subject.press('Enter');
    const link = list.locator('a[href$="/object/sighting/a1a00000-0000-4000-8000-000004000001"]');
    const [record] = await Promise.all([page.waitForEvent('popup'), link.press('Enter')]);
    try {
      await record.waitForURL(/\/object\/sighting\/a1a00000-0000-4000-8000-000004000001/);
      await record.locator('[id^="fields-"][id$="-price"]').first().waitFor();
    } finally {
      await record.close();
    }
    await page.bringToFront();
    await expectSelection('Excluded records');
    if (await subject.getAttribute('aria-expanded') !== 'true' || !(await link.evaluate((el) => el === document.activeElement))) {
      throw new Error('lost the expanded comparison or keyboard focus after returning from its source');
    }
    await subject.press('Enter');
    await panel.getByText('All', { exact: true }).press('Enter');
    await expectSelection('All');
  };
  let propertyUrl;
  let propertyId;
  const openFourProofsView = async (page) => {
    await openMenu(page, 'Properties', 'properties');
    await page.getByText('All properties').first().click();
    await page.getByText('Four guarantees', { exact: true }).last().click();
    await page.waitForURL(/viewId=/);
    await page.reload();
    await expectText(page, 'Four guarantees', 'the four-proofs view is open after a reload');
  };
  // Soft-deletes the probes and their events through the API (Twenty's own delete); safe to run twice or with
  // nothing created. One read and one delete per object, so the run stays inside the dev key's 100 requests a minute.
  const removeProbes = async () => {
    const removeIds = async (plural, ids) => {
      if (ids.length) await graphql(OURS, `mutation { delete${plural}(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
    };
    // Returns every probe's id, trashed ones included, for their events.
    const remove = async (plural, Plural, names) => {
      const { [plural]: found } = await graphql(OURS, `{ ${plural}(filter: { name: { in: ${JSON.stringify(names)} },
        and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }] }) { edges { node { id deletedAt } } } }`);
      await removeIds(Plural, found.edges.filter((e) => !e.node.deletedAt).map((e) => e.node.id));
      return found.edges.map((e) => e.node.id);
    };
    await removeIds('Tasks', (await probeTasks()).map((task) => task.id));
    const listingIds = await remove('listings', 'Listings', [probe.listing, probe.market.listing, probe.market.near, probe.market.sold, ...freshListings]);
    const sightingIds = await remove('sightings', 'Sightings', [...probe.sightings, ...probe.market.sightings].map((s) => s.name));
    const propertyIds = await remove('properties', 'Properties', [probe.property, probe.insideLicence, probe.reconciled, probe.market.property]);
    await remove('areas', 'Areas', [probe.area, probe.market.area]);
    // The match jobs' cron may have matched a probe offer with a sample wish: those Matches' events too.
    const bySide = [['listingId', listingIds], ['sightingId', sightingIds]].filter(([, list]) => list.length);
    const matchIds = bySide.length
      ? (await graphql(OURS, `{ matches(filter: { or: [${bySide.map(([field, list]) => `{ ${field}: { in: ${JSON.stringify(list)} } }`).join(', ')}],
          and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }] }, first: 200) { edges { node { id } } } }`)).matches.edges.map((e) => e.node.id)
      : [];
    await removeEventsAbout([...listingIds, ...sightingIds, ...propertyIds, ...matchIds]);
  };

  const steps = [
    {
      name: 'open-listings',
      async run({ page }) {
        for (const item of ['Listings', 'Properties', 'Sightings', 'Areas']) await expectText(page, item, `side menu shows ${item}`);
        await openMenu(page, 'Listings', 'listings');
        await page.reload();
        for (const header of ['Status', 'Asking price', 'Last confirmed', 'Listed since']) await expectText(page, header, `Listings table header ${header}`);
        await shot(page, 'open-listings');

        // Read the seeded flat without opening a price editor. Reload to exclude a stale widget.
        await page.goto(`${FRONT}/object/listing/a1a00000-0000-4000-8000-000003000001`);
        await page.reload();
        const summary = page.getByTestId('price-sources');
        const toggle = summary.getByTestId('price-toggle');
        await toggle.getByText('1,800,000 EGP', { exact: true }).waitFor();
        if (!(await toggle.innerText()).includes('Listing asking price')) throw new Error('missing listing ask label');
        await toggle.press('Enter');
        const history = summary.getByTestId('price-history');
        await history.waitFor();
        const comparisons = summary.getByTestId('price-comparisons');
        await comparisons.waitFor();
        const counts = await comparisons.innerText();
        for (const fact of ['Records for this property 3', 'Other similar properties 0', 'Insufficient data']) {
          if (!counts.includes(fact)) throw new Error(`unexpected subject evidence: ${counts}`);
        }
        await page.locator('[id^="fields-"][id$="-askingPrice"]').first().waitFor();
        if (await page.locator('[id^="fields-"][id$="-askingGapPercent"]:visible').count()) {
          throw new Error('the owner call shows a gap from the subject’s own prices');
        }
        await checkComparisonFilters(page, comparisons);
        const quoteById = (id) => history.locator(':scope > div').filter({ has: page.locator(`a[href$="/object/sighting/${id}"]`) });
        const office = quoteById('a1a00000-0000-4000-8000-000004000002');
        const facebook = quoteById('a1a00000-0000-4000-8000-000004000001');
        for (const [quoteRow, facts] of [
          [office, ['Another office', '15,000 EGP per m²', '15,000 × 120 = 1,800,000', 'EGP total']],
          [facebook, ['Facebook group', 'No link available', '1,750,000 EGP total', '1,750,000 ÷ 120 ≈ 14,583', 'EGP/m²', 'Price extracted from the group post']],
        ]) {
          const text = await quoteRow.innerText();
          for (const fact of facts) {
            if (!text.includes(fact)) throw new Error(`missing quote detail: ${fact}`);
          }
        }
        const original = sampleId('flat-handoff', 'original');
        await facebook.locator(`a[href$="/object/groupPost/${original}"]`).waitFor();
        const evidence = await history.innerText();
        for (const fact of ['Contract signed',
          'Sale price · 1,750,000 EGP', 'Asking price at the time of the deal · Not recorded', 'ريل شقة وسط البلد (عينة)']) {
          if (!evidence.includes(fact)) throw new Error(`missing price source: ${fact}`);
        }
        await shot(page, 'flat-price-sources');
        const listingUrl = page.url();
        const source = facebook.locator('a[href*="/object/sighting/"]');
        await source.evaluate((link) => link.scrollIntoView({ block: 'start', behavior: 'instant' }));
        const position = await history.evaluate((panel) => panel.scrollTop);
        if (position === 0 && await history.evaluate((panel) => panel.scrollHeight > panel.clientHeight)) throw new Error('expected a scrolled price history');
        const [quote] = await Promise.all([page.waitForEvent('popup'), source.click()]);
        try {
          await quote.waitForURL(/\/object\/sighting\/a1a00000-0000-4000-8000-000004000001/);
          await quote.locator('[id^="fields-"][id$="-price"]').first().waitFor();
        } finally {
          await quote.close();
        }
        await page.bringToFront();
        if (page.url() !== listingUrl || !(await history.isVisible())) throw new Error('lost the original listing or price history');
        if (await history.evaluate((panel) => panel.scrollTop) !== position) throw new Error('lost the price history scroll position');
        await source.press('Escape');
        await history.waitFor({ state: 'hidden' });
        if (!(await toggle.evaluate((button) => button === document.activeElement))) {
          throw new Error('Escape did not return focus to the listing price button');
        }
        await toggle.press('Enter');
        await history.waitFor();
        await toggle.click();
        await history.waitFor({ state: 'hidden' });
        await toggle.getByText('1,800,000 EGP', { exact: true }).waitFor();
      },
    },
    {
      // Areas are not prefilled (Mohamed, 2026-12-06): create one, then a Property in it with the four proofs.
      name: 'create-property',
      async run({ page }) {
        await openMenu(page, 'Areas', 'areas');
        await createFromIndex(page, 'Area', probe.area);
        await expectText(page, probe.area, 'the new area in its side panel');
        const { id: areaId } = await untilSaved('areas', byName(probe.area), 'id', {});
        await openMenu(page, 'Properties', 'properties');
        await createFromIndex(page, 'Property', probe.property);
        await expectText(page, probe.property, 'the new property in its side panel');
        await pickRelation(page, 'area', probe.area);
        const setFlag = async (flag) => {
          await clickField(page, flag);
          await sidePanelField(page, flag).getByText('True').first().waitFor();
        };
        await choose(page, 'finishing', 'Luxury');
        await choose(page, 'lift', 'Working');
        await setFlag('readyToMoveIn');
        await openTab(page, 'Documents', { shows: sidePanelField(page, 'licenceStatus') });
        await choose(page, 'licenceStatus', 'Reconciliation complete');
        await openTab(page, 'More', { shows: sidePanelField(page, 'hasGasMeter') });
        for (const flag of ['hasElectricityMeter', 'hasWaterMeter', 'hasGasMeter']) await setFlag(flag);
        await page.getByRole('button', { name: /^Open/ }).click();
        await page.waitForURL(/\/object\/property\/[0-9a-f-]{36}/);
        propertyUrl = page.url().split('#')[0];
        propertyId = propertyUrl.split('/').pop();
        await untilSaved('properties', propertyId, 'name areaId finishing lift readyToMoveIn licenceStatus hasElectricityMeter hasWaterMeter hasGasMeter', {
          name: probe.property, areaId, finishing: 'LUX', lift: 'WORKS', readyToMoveIn: true, licenceStatus: 'RECONCILED',
          hasElectricityMeter: true, hasWaterMeter: true, hasGasMeter: true,
        });
        await page.goto(propertyUrl);
        await page.reload(); // every value below is read back from the server
        await expectText(page, probe.area, 'the property page shows its area after a reload');
        const wanted = {
          Property: { finishing: 'Luxury', lift: 'Working', readyToMoveIn: 'True' },
          Documents: { licenceStatus: 'Reconciliation complete' },
          More: { hasElectricityMeter: 'True', hasWaterMeter: 'True', hasGasMeter: 'True' },
        };
        for (const [tab, fields] of Object.entries(wanted)) {
          if (tab !== 'Property') await openTab(page, tab);
          for (const [field, value] of Object.entries(fields)) await expectField(page, field, value);
        }
        await shot(page, 'create-property');
      },
    },
    {
      // From the Property's سجل الأسعار tab: each Add New makes a Sighting of this Property.
      name: 'add-sightings',
      async run({ page }) {
        await openTab(page, 'Price history');
        for (const sighting of probe.sightings) {
          const add = page.getByText('Add New', { exact: true }).last();
          await add.waitFor({ state: 'visible' });
          const box = await add.boundingBox();
          await page.mouse.click(box.x + 10, box.y + box.height / 2);
          await page.getByPlaceholder('Description').waitFor();
          await page.keyboard.type(sighting.name);
          await page.keyboard.press('Enter');
          await expectText(page, sighting.name, `side panel of ${sighting.name}`);
          if (sighting === probe.sightings[0]) await choose(page, 'source', 'Facebook group');
          await clickField(page, 'price');
          await page.getByPlaceholder('Currency').waitFor();
          await page.keyboard.type(sighting.price);
          await page.keyboard.press('Enter');
          await sidePanelField(page, 'price').getByText(sighting.shown).first().waitFor();
          const close = page.getByRole('button', { name: 'Close side panel' });
          await close.click();
          await close.waitFor({ state: 'hidden' });
          await untilSaved('sightings', byName(sighting.name), 'propertyId price { amountMicros }', { propertyId, price: { amountMicros: Number(sighting.price) * 1e6 } });
        }
        await page.goto(propertyUrl);
        await page.reload();
        await openTab(page, 'Price history');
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
        await openMenu(page, 'Listings', 'listings');
        await createFromIndex(page, 'Listing', probe.listing);
        await expectText(page, probe.listing, 'the new listing in its side panel');
        await pickRelation(page, 'property', probe.property);
        await page.getByRole('button', { name: /^Open/ }).click();
        await page.waitForURL(/\/object\/listing\/[0-9a-f-]{36}/);
        await untilSaved('listings', byName(probe.listing), 'propertyId', { propertyId });
        await page.reload();
        await expectText(page, probe.property, 'the listing page shows its property after a reload');
        const status = await recordFieldText(page, 'status');
        if (!status.includes('Available')) throw new Error(`a new listing should be Available, shows "${status}"`);
        await page.getByTestId('price-toggle').press('Enter');
        const history = page.getByTestId('price-history');
        const unlinked = history.locator(':scope > div').filter({ hasText: probe.sightings[0].name });
        await unlinked.getByText('No original post linked to this price', { exact: true }).waitFor();
        await page.getByTestId('price-toggle').press('Enter');
        await shot(page, 'create-listing');
      },
    },
    {
      // Rent changes what the listing's prices mean; papers checked records who saw which papers, and when.
      name: 'listing-rent-and-papers',
      async run({ page }) {
        await openMenu(page, 'Listings', 'listings');
        await openInSidePanel(page, probe.listing, 'Overview', 'dealType');
        // The listing's price card expands above the fields once its record arrives.
        await page.getByTestId('price-sources').filter({ hasText: probe.listing }).getByTestId('price-toggle').waitFor();
        await choose(page, 'dealType', 'Rent');
        await page.getByRole('button', { name: 'Close side panel' }).click();
        await untilSaved('listings', byName(probe.listing), 'dealType', { dealType: 'RENT' });

        await openMenu(page, 'Properties', 'properties');
        await openInSidePanel(page, probe.property, 'Documents', 'papersCheckedAt');
        await clickField(page, 'papersCheckedAt');
        // Picking a day saves and closes the picker; an Escape now would close the side panel.
        await page.locator('.react-datepicker__day--today').first().click();
        await page.locator('.react-datepicker').waitFor({ state: 'hidden' });
        await clickField(page, 'papersSeen');
        for (const paper of ['Registered contract', 'Licensed']) await page.getByRole('listbox').getByText(paper, { exact: true }).click();
        await page.keyboard.press('Escape');
        await page.getByRole('listbox').waitFor({ state: 'hidden' });
        await page.getByRole('button', { name: 'Close side panel' }).click();
        await untilSaved('properties', propertyId, 'papersCheckedAt papersSeen',
          (p) => p?.papersCheckedAt !== null && [...(p?.papersSeen ?? [])].sort().join() === 'LICENCE,REGISTERED_CONTRACT');

        // Read back from the server: the record pages after a reload, then the API.
        await page.goto(propertyUrl);
        await page.reload();
        await openTab(page, 'Documents');
        // The field's box renders before its values, so a read right after the reload can find only the label
        // (#208): wait until both chips are shown, then check.
        await page
          .waitForFunction(
            (papers) => {
              const text = document.querySelector('[id^="fields-"][id$="-papersSeen"]')?.textContent ?? '';
              return papers.every((paper) => text.includes(paper));
            },
            ['Registered contract', 'Licensed'],
            { timeout: 15000 },
          )
          .catch(() => {});
        const papers = await recordFieldText(page, 'papersSeen');
        for (const paper of ['Registered contract', 'Licensed']) if (!papers.includes(paper)) throw new Error(`after reload papersSeen shows "${papers}", missing ${paper}`);
        const checkedAt = await recordFieldText(page, 'papersCheckedAt');
        if (!/\d/.test(checkedAt)) throw new Error(`after reload papersCheckedAt shows "${checkedAt}", expected a date`);
        await shot(page, 'listing-rent-and-papers-property');

        const [listingId] = await idsByName(OURS, 'listings', probe.listing);
        await page.goto(`${FRONT}/object/listing/${listingId}`);
        await page.reload();
        await expectText(page, probe.property, 'the listing page after a reload');
        const dealType = await recordFieldText(page, 'dealType');
        if (!dealType.includes('Rent')) throw new Error(`after reload dealType shows "${dealType}", expected Rent`);
        await shot(page, 'listing-rent-and-papers-listing');

        const today = new Date().toISOString().slice(0, 10);
        const { listings, properties } = await graphql(OURS, `{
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
        await rowName(page, probe.property).click();
        await choose(page, 'lift', 'Out of order');
        await page.getByRole('button', { name: 'Close side panel' }).click();
        await untilSaved('properties', propertyId, 'lift', { lift: 'NOT_WORKING' });
        await openView();
        await tableLoaded(page);
        if (await page.locator('[data-testid^="row-id-"]').getByText(probe.property, { exact: true }).count()) throw new Error('the four-proofs view still lists the property with its lift عطلان');
        await shot(page, 'four-proofs-view-dropped');
      },
    },
    {
      // داخل الرخصة is not licensed (Mohamed, 2026-12-06): with the other three proofs holding, the view must
      // still drop it. A control with خالصة التصالح and the same proofs shows the view is loaded and filtering.
      name: 'four-proofs-inside-licence',
      async run({ page }) {
        const proofs = 'finishing: LUX, lift: WORKS, hasElectricityMeter: true, hasWaterMeter: true, hasGasMeter: true, readyToMoveIn: true';
        await graphql(OURS, `mutation { createProperties(data: [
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
        const { createArea: area } = await graphql(OURS, `mutation { createArea(data: { name: ${JSON.stringify(m.area)} }) { id } }`);
        const { createProperty: property } = await graphql(OURS, `mutation { createProperty(data: {
          name: ${JSON.stringify(m.property)}, areaId: "${area.id}", sizeM2: 100 }) { id } }`);
        await graphql(OURS, `mutation { createSightings(data: [${m.sightings.map((x) => `{ name: ${JSON.stringify(x.name)}, propertyId: "${property.id}",
          dealType: ${x.dealType}, priceUnit: ${x.unit}, price: { amountMicros: ${x.price * 1e6}, currencyCode: "EGP" },
          seenAt: "${daysAgo(x.daysAgo ?? 1)}" }`).join(', ')}]) { id } }`);
        const listingIds = {};
        for (const [key, asking, status] of [['listing', 2_600_000, 'AVAILABLE'], ['near', 2_246_000, 'AVAILABLE'], ['sold', 2_600_000, 'SOLD']]) {
          ({ createListing: { id: listingIds[key] } } = await graphql(OURS, `mutation { createListing(data: { name: ${JSON.stringify(m[key])},
            propertyId: "${property.id}", dealType: SALE, status: ${status}, askingPrice: { amountMicros: ${asking * 1e6}, currencyCode: "EGP" } }) { id } }`));
        }

        await runJob('area-price-rollup');
        const read = async () => {
          const { area: a, property: p, listings: l } = await graphql(OURS, `{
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
        for (const [object, id, field, shown, tab] of [['area', area.id, 'medianPricePerM2', '20k'], ['property', property.id, 'marketEstimate', '2m', 'Price']]) {
          await page.goto(`${FRONT}/object/${object}/${id}`);
          await page.reload();
          if (tab) await openTab(page, tab);
          await expectField(page, field, shown);
          await shot(page, `area-price-rollup-${object}-${shown}`);
        }
        for (const id of [listingIds.listing, listingIds.near]) {
          await page.goto(`${FRONT}/object/listing/${id}`);
          await page.reload();
          await page.locator('[id^="fields-"][id$="-askingPrice"]').first().waitFor();
          await page.getByTestId('price-toggle').press('Enter');
          const panel = page.getByTestId('price-comparisons');
          await panel.waitFor();
          if (!(await panel.innerText()).includes('Other similar properties 0')
            || await page.locator('[id^="fields-"][id$="-askingGapPercent"]:visible').count()) {
            throw new Error('a one-property area must not show a market judgment on the listing');
          }
          await shot(page, `area-price-rollup-listing-${id}`);
        }
        await openMenu(page, 'Listings', 'listings');
        await page.getByText('All listings').first().click();
        await page.getByText('Above market', { exact: true }).last().click();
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
        await graphql(OURS, `mutation { createListings(data: [${Object.values(probe.fresh).map((l) => `{ name: ${JSON.stringify(l.name)},
          dealType: ${l.dealType ?? 'SALE'}, status: AVAILABLE, lastConfirmedAt: "${daysAgo(l.days)}" }`).join(', ')}]) { id } }`);
        const kind = (title) => (title.startsWith('اتصل بالمالك') ? 'call' : title.startsWith('العرض لسه مش متأكد') ? 'escalation' : title);
        const state = async () => {
          const { listings } = await graphql(OURS, `{ listings(filter: { name: { in: ${JSON.stringify(freshListings)} } }) { edges { node { name status } } } }`);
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
          await graphql(OURS, `mutation { updateTask(id: "${call.id}", data: { createdAt: "${daysAgo(l.unconfirmedDaysAgo + 1 / 24)}" }) { id } }`);
        }
        const [confirmedId] = await idsByName(OURS, 'listings', probe.fresh.confirmed.name);
        await graphql(OURS, `mutation { updateListing(id: "${confirmedId}", data: { status: AVAILABLE, lastConfirmedAt: "${new Date().toISOString()}" }) { id } }`);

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
        const [id] = await idsByName(OURS, 'listings', probe.fresh.unconfirm.name);
        await page.goto(`${FRONT}/object/listing/${id}`);
        await page.reload();
        await expectText(page, probe.fresh.unconfirm.name, 'the stale listing page after a reload');
        await expectField(page, 'status', 'Needs confirmation');
        await page.getByText('Tasks', { exact: true }).filter({ visible: true }).first().click();
        await expectText(page, `اتصل بالمالك وأكد العرض: ${probe.fresh.unconfirm.name}`, 'the call task on the listing tasks tab');
        await shot(page, 'listing-freshness');

        noWrites('listing-freshness', await runJob('listing-freshness'));
        await expectState('a third run', second);
      },
    },
    {
      // A side-effect check, not a click: the probe property exists in our workspace and is invisible from the
      // hidden test workspace, where the same object exists (the query would fail if it did not).
      name: 'workspace-boundary',
      async run() {
        const inOurs = await idsByName(OURS, 'properties', probe.property);
        const inTest = await idsByName(TEST, 'properties', probe.property);
        if (inOurs.length !== 1) throw new Error(`our workspace should have the probe property once, has ${inOurs.length}`);
        if (inTest.length !== 0) throw new Error(`the test workspace sees our probe property (${inTest.length})`);
        const testTotal = (await graphql(TEST, '{ properties { totalCount } listings { totalCount } sightings { totalCount } areas { totalCount } }'));
        console.log(`     our workspace has the probe property; the test workspace has the objects (${Object.entries(testTotal).map(([k, v]) => `${k} ${v.totalCount}`).join(', ')}) and not the probe`);
      },
    },
    {
      // Soft-deletes the probes through the API (Twenty's own delete), then proves from the UI they are gone.
      name: 'cleanup-listings',
      async run({ page }) {
        await removeProbes();
        const leftTasks = await probeTasks();
        if (leftTasks.length) throw new Error(`the freshness probes still have ${leftTasks.length} live tasks after cleanup`);
        for (const [label, urlPart, name] of [['Listings', 'listings', probe.listing], ['Listings', 'listings', probe.fresh.unconfirm.name], ['Properties', 'properties', probe.property], ['Sightings', 'sightings', probe.sightings[0].name], ['Areas', 'areas', probe.area], ['Areas', 'areas', probe.market.area]]) {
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

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'listings', order: 10, steps: listingsSteps };
