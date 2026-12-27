import assert from 'node:assert/strict';

import { SAMPLE_LISTING } from './listing-media.mjs';
import { recordTabs } from './tabs.mjs';

const GENERIC = ['Timeline', 'Tasks', 'Notes', 'Files', 'Emails', 'Calendar'];

const openRecord = async (page, menu, plural, name, singular) => {
  await page.locator(`a[href^="/objects/${plural}"]`).filter({ hasText: menu }).first().click();
  await page.waitForURL(new RegExp(`/objects/${plural}`));
  await page.locator('[data-testid^="row-id-"]').getByText(name, { exact: true }).first().click();
  await page.getByRole('button', { name: /^Open/ }).click();
  await page.waitForURL(new RegExp(`/object/${singular}/[0-9a-f-]{36}`));
  await page.locator('html[lang="en"][dir="ltr"]').waitFor({ state: 'attached' });
};

const checkFit = async (controls) => {
  const clipped = await controls.evaluateAll((items) => items.filter((item) => {
    const { left, right, top, height } = item.getBoundingClientRect();
    return item.scrollWidth > item.clientWidth ||
      [left + 2, right - 2].some((x) => !item.contains(document.elementFromPoint(x, top + height / 2)));
  }).map((item) => item.innerText));
  assert.deepEqual(clipped, [], 'record tabs must fit without clipping');
};

export const recordTabsSteps = ({ FRONT, shot }) => [
  {
    name: 'listing-tab-focus',
    async run({ page }) {
      await page.goto(`${FRONT}/object/listing/${SAMPLE_LISTING}`);
      const tabs = recordTabs(page);
      const vivia = tabs.filter({ hasText: /^(Vivia|فيفيا)$/ });
      await tabs.filter({ hasText: /^(Post|البوست)$/ }).focus();
      const before = await vivia.screenshot();
      await page.keyboard.press('Tab');
      assert.ok(await vivia.evaluate((tab) => tab.matches(':focus-visible')), 'Tab must reach Vivia');
      assert.ok(!before.equals(await vivia.screenshot()), 'Vivia must visibly change on keyboard focus');
      const hash = await vivia.evaluate((tab) => tab.hash);
      await page.keyboard.press('Enter');
      await page.waitForURL((url) => url.hash === hash);
    },
  },
  {
    name: 'record-tabs',
    async run({ page }) {
      const desktop = page.viewportSize();
      const tabs = recordTabs(page);
      const tab = (title) => tabs.filter({ hasText: new RegExp(`^${title}$`) });
      const more = page.getByTestId('tab-tab-more-button').filter({ visible: true });
      const titles = async () => (await tabs.allInnerTexts()).map((text) => text.trim());
      const checkStrip = async (primary) => {
        await more.waitFor();
        assert.deepEqual(await titles(), primary);
        await checkFit(tabs.or(more));
      };
      const checkMore = async (primary, object) => {
        await checkStrip(primary);
        assert.equal((await more.innerText()).trim(), 'More');
        await more.press('Enter');
        await tab('Timeline').and(page.locator(':focus')).waitFor();
        assert.deepEqual(await titles(), [...primary, ...GENERIC]);
        const hashes = await tabs.evaluateAll((links) => links.map((link) => link.hash));
        assert.equal(new Set(hashes).size, hashes.length, 'each tab must open its own destination');
        for (const hash of hashes) assert.match(hash, /^#[0-9a-f-]{36}$/);
        await shot(page, `record-tabs-${object}-more`);
        for (const title of ['Tasks', 'Notes', 'Files']) {
          await page.keyboard.press('Tab');
          await tab(title).and(page.locator(':focus')).waitFor();
        }
        const hash = await tab('Files').evaluate((link) => link.hash);
        await page.keyboard.press('Enter');
        await page.waitForURL((url) => url.hash === hash);
        const files = page.getByText('Add file', { exact: true }).filter({ visible: true });
        await files.waitFor();
        await page.setViewportSize({ width: 390, height: 844 });
        await page.reload();
        await files.waitFor();
        assert.equal(new URL(page.url()).hash, hash);
        await more.getByText('Files', { exact: true }).waitFor();
        await checkStrip(primary);
        await more.click();
        for (const title of GENERIC) await tab(title).waitFor();
        await checkFit(tabs);
        await shot(page, `record-tabs-${object}-narrow`);
        await page.keyboard.press('Escape');
        await more.and(page.locator(':focus')).waitFor();
        await page.setViewportSize(desktop);
      };

      await openRecord(page, 'People', 'people', 'هالة (عينة)', 'person');
      await page.getByText('Client details', { exact: true }).first().waitFor();
      await checkStrip(['Client', 'Properties']);
      await shot(page, 'record-tabs-person');
      await tab('Properties').click();
      await page.getByText('Sightings posted', { exact: true }).first().waitFor();
      await tab('Client').click();
      await page.getByText('Client details', { exact: true }).first().waitFor();
      await checkMore(['Client', 'Properties'], 'person');

      await openRecord(page, 'Offices', 'companies', 'مكتب النور للعقارات (عينة)', 'company');
      await page.getByText('Relationship', { exact: true }).first().waitFor();
      await checkStrip(['Office']);
      await shot(page, 'record-tabs-office');
      await tab('Office').click();
      await page.getByText('Relationship', { exact: true }).first().waitFor();
      await checkMore(['Office'], 'office');
    },
  },
];

export const group = {
  name: 'record-tabs', order: 21, steps: recordTabsSteps,
  scope: [
    { glob: 'packages/twenty-ui/src/input/button/components/TabButton/internals/components/StyledTabBase.tsx', why: 'keyboard focus on listing tabs' },
    { glob: 'packages/twenty-front/src/modules/page-layout/components/AlameenRecordTabs.tsx', why: 'record tab navigation' },
    { glob: 'packages/twenty-front/src/modules/page-layout/utils/getAlameenRecordTabPresentation.ts', why: 'installed record tab selection' },
    { glob: '.claude/skills/verify/tabs.mjs', why: 'visible record tabs' },
    { glob: 'packages/twenty-apps/alameen/src/page-layouts/{person-market,person-wishes,office}-tab.page-layout-tab.ts', why: 'Client, Properties and Office tabs' },
  ],
};
