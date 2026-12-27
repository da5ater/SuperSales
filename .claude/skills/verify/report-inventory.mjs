import assert from 'node:assert/strict';

export const inventoryProbe = ({ FRONT, gql, route, untilSaved, removeEventsAbout, egp, openReport, setTarget, shot }) => {
  const run = Date.now();
  const areaName = `Inventory ${run}`;
  const records = { WishAreas: [], Wishes: [], Listings: [], Deals: [], Properties: [], People: [], Areas: [] };
  const create = async (object, plural, fields) => {
    const result = await gql(`mutation { create${object}(data: { ${fields} }) { id } }`);
    const { id } = result['create' + object];
    records[plural].push(id);
    return id;
  };
  const cleanup = async () => {
    if (!records.Areas.length) return;
    const touched = Object.values(records).flat();
    for (const [plural, ids] of Object.entries(records)) {
      if (!ids.length) continue;
      const filter = `{ id: { in: ${JSON.stringify(ids)} } }`;
      await gql(`mutation { delete${plural}(filter: ${filter}) { id } }`);
      await untilSaved(plural[0].toLowerCase() + plural.slice(1), filter, 'id', null);
    }
    if (records.People.length) {
      const filter = `{ buyerId: { in: ${JSON.stringify(records.People)} } }`;
      const { deleteMatches } = await gql(`mutation { deleteMatches(filter: ${filter}) { id } }`);
      touched.push(...deleteMatches.map(({ id }) => id));
      await untilSaved('matches', filter, 'id', null);
    }
    await removeEventsAbout(touched);
  };

  const step = {
    name: 'reports-inventory-gap',
    async run({ page }) {
      await setTarget('deals:10');
      const area = await create('Area', 'Areas', `name: "${areaName}"`);
      for (const [first, budget, copies] of [['Nour', 2_000_000, 2], ['Samir', 2_200_000, 1]]) {
        const buyer = await create('Person', 'People', `name: { firstName: "${first}", lastName: "${areaName}" }, buyerStage: QUALIFIED`);
        for (let i = 0; i < copies; i++) {
          const wish = await create('Wish', 'Wishes', `name: "${first} ${run} ${i}", buyerId: "${buyer}", dealType: SALE,
            status: ACTIVE, propertyTypes: [APARTMENT], paymentMode: CASH, budgetMax: ${egp(budget)}`);
          await create('WishArea', 'WishAreas', `wishId: "${wish}", areaId: "${area}"`);
        }
      }
      const flat = (name) => create('Property', 'Properties', `name: "${name} ${run}", areaId: "${area}", propertyType: APARTMENT, sizeM2: 120`);
      const listing = (property, price, status, days) => create('Listing', 'Listings', `name: "Listing ${records.Listings.length} ${run}",
        propertyId: "${property}", status: ${status}, dealType: SALE, askingPrice: ${egp(price)},
        lastConfirmedAt: "${new Date(run - days * 86_400_000).toISOString()}"`);
      const expensive = await flat('Reposted');
      await listing(expensive, 2_600_000, 'AVAILABLE', 2);
      const repost = await listing(expensive, 2_600_000, 'AVAILABLE', 1);
      const stale = await flat('Stale');
      await listing(stale, 1_500_000, 'UNCONFIRMED', 35);
      const suitable = await flat('Affordable');
      const available = await listing(suitable, 1_500_000, 'RESERVED', 1);
      const sale = await create('Deal', 'Deals', `name: "Unknown price ${run}", propertyId: "${await flat('Sold')}",
        stage: CLOSED, dealType: SALE, agreedAt: "${new Date().toISOString()}"`);
      const denied = await route('/monthly-target', {}, 'agent');
      assert.equal(denied.report, null);
      assert.equal(denied.inventoryGap, null);

      const control = (name) => page.getByTestId('inventory-gap-' + name);
      const money = async () => {
        await openReport(page, 'Money', 'Outstanding commission');
        await control('area').selectOption(area);
        await control('deal').selectOption('SALE');
      };
      const summary = async (unmatched, homes) => {
        for (const label of ['Qualified buyers · 2', `Unmatched buyers · ${unmatched}`, `Available homes · ${homes}`, 'Stale homes · 1']) {
          await control('summary').getByText(label, { exact: true }).waitFor();
        }
        for (const id of records.People) {
          const row = control('buyer-' + id);
          await row.getByText(unmatched ? 'Over budget' : 'Matched', { exact: true }).waitFor();
          await row.locator(`a[href$="/object/person/${id}"]`).waitFor();
          if (!unmatched) await row.locator(`a[href$="/object/listing/${available}"]`).waitFor();
          assert.equal(await row.locator('a[href*="/object/wish/"]').count(), 1);
        }
      };
      const today = async () => {
        await page.goto(FRONT);
        await page.getByText('Today', { exact: true }).first().click();
        await page.waitForURL(/\/page\//);
        await page.reload();
        await page.getByTestId('today-quota-action').waitFor();
        return page.getByTestId('today-inventory-action').filter({ hasText: areaName });
      };

      await money();
      await page.getByTestId('monthly-target-held').press('Enter');
      await page.getByTestId('monthly-target-held-detail').getByText('Deals ÷ close rate after attendance', { exact: false }).waitFor();
      await control('deal').selectOption('RENT');
      await control('summary').getByText('Qualified buyers · 0', { exact: true }).waitFor();
      await control('deal').selectOption('SALE');
      await control('demand').press('Enter');
      await summary(2, 1);
      await page.locator('[data-testid="inventory-gap-buyers"] + [data-testid="inventory-gap-homes"]').waitFor();
      const action = await control('action').innerText();
      assert.ok(action.includes(areaName) && action.includes('2,000,000 EGP'), action);
      await shot(page, 'inventory-demand');
      await control('stock').press('Space');
      await page.locator('[data-testid="inventory-gap-homes"] + [data-testid="inventory-gap-buyers"]').waitFor();
      await control('homes').locator(`a[href$="/object/deal/${sale}"]`).getByText('Price unknown', { exact: true }).waitFor();
      await control('home-' + expensive).locator(`a[href$="/object/listing/${repost}"]`).waitFor();
      assert.match(await control('home-' + expensive).innerText(), /2,600,000 EGP/);
      assert.match(await control('home-' + expensive).innerText(), /Reposts · 1/);
      await control('home-' + stale).getByText('Stale', { exact: true }).waitFor();
      assert.equal(await control('action').innerText(), action);
      await shot(page, 'inventory-stock');
      const before = await today();
      await before.waitFor();
      assert.equal(await before.count(), 1);
      assert.equal(await before.innerText(), action);
      await shot(page, 'inventory-today');

      await page.goto(`${FRONT}/object/listing/${available}`);
      const field = page.locator('[id^="fields-"][id$="-status"]').filter({ visible: true }).first();
      await field.getByText('Reserved', { exact: true }).waitFor();
      const position = { x: 20, y: 12 };
      await field.hover({ position });
      await page.waitForTimeout(300);
      await field.click({ position });
      await page.getByRole('listbox').getByText('Available', { exact: true }).click();
      await untilSaved('listings', available, 'status', { status: 'AVAILABLE' });
      await page.reload();
      await field.getByText('Available', { exact: true }).waitFor();
      await money();
      await summary(0, 2);
      assert.equal(await control('action').filter({ hasText: areaName }).count(), 0);
      await shot(page, 'inventory-matched');
      assert.equal(await (await today()).count(), 0);
    },
  };
  return { step, cleanup };
};
