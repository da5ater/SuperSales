import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, untilServer, workspaceApi } from './api.mjs';

export const personalLanguageSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const { ours } = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8'));
  const gql = (query) => graphql(OURS, query);
  const membership = async ({ email }) => {
    const { workspaceMembers } = await graphql(OURS, `{ workspaceMembers(filter: { userEmail: { eq: ${JSON.stringify(email)} } }) { edges { node { id locale } } } }`);
    assert.equal(workspaceMembers.edges.length, 1);
    return workspaceMembers.edges[0].node;
  };
  const preference = async (account) => (await membership(account)).locale;
  const visible = (page, text) => page.getByText(text, { exact: true }).filter({ visible: true }).first();
  const direction = async (element, locale) => {
    const actual = await untilServer('visible control direction', async () => {
      await element.waitFor({ state: 'visible' });
      return element.evaluate((node) => node.isConnected ? getComputedStyle(node).direction : '');
    }, (value) => value !== '', { seconds: 5 });
    if (actual !== (locale === 'en' ? 'ltr' : 'rtl')) throw new Error(`Expected ${locale} control direction, got ${actual}`);
  };
  const checkLanguage = async (page, locale) => {
    const dir = locale === 'en' ? 'ltr' : 'rtl';
    await page.locator(`html[lang="${locale}"][dir="${dir}"]`).waitFor();
    if (!page.url().includes('/settings/')) {
      await visible(page, locale === 'en' ? 'Properties' : 'العقارات').waitFor();
    }
  };
  const sharedDevice = async (page, ids) => {
    const apartment = `${FRONT}/object/property/${ids.property}`;
    const confirmMember = async (account, navigate) => {
      const member = await membership(account);
      const [response] = await Promise.all([
        page.waitForResponse((r) => new URL(r.url()).pathname === '/metadata' && r.request().method() === 'POST' &&
          r.request().postDataJSON()?.operationName === 'GetCurrentUser' && r.frame() === page.mainFrame()),
        navigate(),
      ]);
      const { currentUser } = (await response.json()).data;
      assert.equal(currentUser.currentWorkspace.id, ids.workspace);
      assert.equal(currentUser.workspaceMember.id, member.id);
      assert.equal(currentUser.workspaceMember.locale, member.locale);
      assert.equal(currentUser.workspaceMember.userWorkspaceId, currentUser.currentUserWorkspace.id);
      return member.locale;
    };
    const checkShell = async (locale) => {
      await checkLanguage(page, locale);
      const en = locale === 'en';
      for (const label of [en ? 'Settings' : 'الإعدادات', en ? 'Today' : 'اليوم', en ? 'Money' : 'الفلوس']) {
        await visible(page, label).waitFor();
      }
      assert.equal(await visible(page, en ? 'العقارات' : 'Properties').count(), 0);
    };
    const open = async (account, navigate) => {
      const locale = await confirmMember(account, navigate);
      await checkShell(locale);
      await visible(page, 'شقة ١٢٠ متر - وسط البلد (عينة)').waitFor();
      await visible(page, locale === 'en' ? 'Apartment' : 'شقة').waitFor();
      return locale;
    };
    assert.equal(await preference(ours.owner), 'ar-SA', 'Shared-device check needs the Arabic fixture account');
    assert.equal(await preference(ours.verify), 'en', 'Shared-device check needs the English fixture account');
    let locale = await open(ours.verify, () => page.goto(apartment));
    for (const account of [ours.owner, ours.verify]) {
      await page.getByTestId('workspace-dropdown').click();
      await page.locator('.tabler-icon-dots-vertical').filter({ visible: true }).last().click();
      await visible(page, locale === 'en' ? 'Log out' : 'تسجيل الخروج').click();
      await page.waitForURL((url) => url.pathname === '/welcome');
      await page.goto(`${FRONT}/welcome?locale=en`);
      await page.getByPlaceholder('Email').fill(account.email);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByPlaceholder('Password').fill(account.password);
      const signedInLocale = await confirmMember(account, () => page.getByRole('button', { name: 'Sign in', exact: true }).click());
      await page.getByTestId('workspace-dropdown').waitFor();
      await checkShell(signedInLocale);
      await open(account, () => page.goto(apartment));
      locale = await open(account, () => page.reload());
      await shot(page, `shared-device-${locale}`);
    }
  };
  const change = async (page, locale) => {
    const english = locale === 'en';
    await page.goto(`${FRONT}/settings/experience`);
    const picker = visible(page, english ? 'العربية' : 'English');
    await direction(picker, english ? 'ar-SA' : 'en');
    await picker.click();
    await visible(page, english ? 'الإنجليزية' : 'Arabic').click();
    await untilServer('saved language', () => preference(ours.verify), locale);
    const selected = visible(page, english ? 'English' : 'العربية');
    await checkLanguage(page, locale);
    await direction(selected, locale);
    await page.reload();
    await checkLanguage(page, locale);
    await direction(selected, locale);
  };

  return [{
    name: 'personal-language',
    async run({ page }) {
      const ids = JSON.parse(execFileSync('node', [join(DEV, 'seed.mjs'), '--ids'], { encoding: 'utf8' }));
      const members = [ours.owner, ours.dad];
      const before = await Promise.all(members.map(preference));
      await sharedDevice(page, ids);
      const created = new Map();
      const listingName = 'بيع';
      const postName = '١٢/١٠ عقارات · Sale: بيع ← ١٢، EGP · طلب في القاهرة';
      const inspect = async (locale) => {
        const english = locale === 'en';
        for (const [kind, name, label, opposite] of [
          ['property', 'شقة ١٢٠ متر - وسط البلد (عينة)', 'Apartment', 'شقة'],
          ['listing', 'بيع شقة وسط البلد (عينة)', 'Available', 'متاح'],
        ]) {
          await page.goto(`${FRONT}/object/${kind}/${ids[kind]}`);
          await checkLanguage(page, locale);
          await visible(page, name).waitFor();
          await visible(page, english ? label : opposite).waitFor();
          if (await visible(page, english ? opposite : label).count()) throw new Error(`${kind} has a stale option label`);
          await shot(page, `${kind}-${locale}`);
        }
        await visible(page, english ? 'Vivia' : 'فيفيا').click();
        const photos = page.locator('[data-testid^="gallery-photo-"]');
        await direction(photos.first(), locale);
        await direction(photos.nth(1), locale);
        const [first, second] = await Promise.all([photos.first().boundingBox(), photos.nth(1).boundingBox()]);
        if (!(english ? first.x < second.x : first.x > second.x)) throw new Error(`Wrong gallery order for ${locale} at ${first.x} and ${second.x}`);
        await photos.first().press('Enter');
        await direction(page.getByRole('button', { name: english ? 'Next' : 'التالية', exact: true }), locale);
        await page.getByRole('button', { name: english ? 'Back to photos' : 'رجوع للصور', exact: true }).click();
        await direction(photos.first(), locale);
        await shot(page, `gallery-${locale}`);
        await visible(page, english ? 'Today' : 'اليوم').click();
        await page.waitForURL(/\/page\//);
        await visible(page, english ? 'Decisions' : 'القرارات').click();
        await page.getByText(english ? /^(No decisions right now|Skip)$/ : /^(مفيش قرارات دلوقتي|تخطي)$/).first().waitFor();
        await shot(page, `decisions-${locale}`);
        await visible(page, english ? 'Assistant activity' : 'شغل المساعد').click();
        await visible(page, english ? 'Today’s calls' : 'مكالمات النهارده').waitFor();
        const listing = page.getByTestId('new-listing-' + created.get('Listings'));
        await listing.scrollIntoViewIfNeeded();
        await direction(listing, locale);
        await listing.focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        if (!await listing.evaluate((node) => node === document.activeElement)) throw new Error('Cannot return to the listing with Shift+Tab');
        await listing.locator('bdi').first().waitFor();
        if (await listing.locator('bdi').first().textContent() !== listingName) throw new Error('Today changed the listing name');
        if (await listing.getByText(english ? 'Sale' : 'بيع', { exact: true }).count() !== (english ? 1 : 2)) throw new Error('Wrong listing deal label');
        await shot(page, `today-${locale}`);
        await visible(page, english ? 'Funnel' : 'القمع').click();
        const row = page.getByTestId('post-report-' + created.get('Posts'));
        await row.scrollIntoViewIfNeeded();
        await row.getByText(english ? 'Instagram' : 'إنستجرام', { exact: true }).waitFor();
        await direction(row, locale);
        if (await row.locator('bdi').textContent() !== postName) throw new Error('Report changed the post name');
        await shot(page, `funnel-${locale}`);
        await visible(page, english ? 'Money' : 'الفلوس').click();
        await visible(page, english ? 'Outstanding commission by stage' : 'العمولة الباقية حسب المرحلة').scrollIntoViewIfNeeded();
        await visible(page, english ? 'Agreed' : 'اتفقنا').waitFor();
        await visible(page, english ? 'Unpaid' : 'مدفعش').waitFor();
        await visible(page, english ? 'Total' : 'المجموع').waitFor();
        await shot(page, `money-${locale}`);
        const viewport = page.viewportSize();
        try {
          await page.setViewportSize({ width: 390, height: 844 });
          await page.reload();
          await page.getByTestId('commission-board').waitFor();
          const viewButton = (mode, name) => page.getByTestId('commission-view-' + mode)
            .and(page.getByRole('button', { name, exact: true }));
          await viewButton('board', english ? 'Board, selected' : 'لوحة، محددة').waitFor();
          const list = viewButton('list', english ? 'List' : 'قائمة');
          await direction(list, locale);
          await list.press('Space');
          await viewButton('board', english ? 'Board' : 'لوحة').waitFor();
          const selectedList = viewButton('list', english ? 'List, selected' : 'قائمة، محددة');
          await selectedList.waitFor();
          const cards = page.getByTestId('commission-list').locator('[data-testid^="commission-card-"]');
          await cards.first().waitFor();
          const overflow = await cards.evaluateAll((nodes) => nodes.some((node) => {
            const rect = node.getBoundingClientRect();
            return !rect.width || rect.left < 0 || rect.right > innerWidth || node.scrollWidth > node.clientWidth;
          }));
          if (overflow) throw new Error(`Money list cards clipped in ${locale}`);
          await selectedList.scrollIntoViewIfNeeded();
          const controls = page.locator('[data-testid^="commission-view-"], [data-testid^="commission-filter-"]');
          const clipped = await controls.evaluateAll((nodes) => nodes.filter((node) => {
            const rect = node.getBoundingClientRect();
            return !rect.width || rect.left < 0 || rect.right > innerWidth;
          }).map((node) => node.dataset.testid));
          if (clipped.length) throw new Error(`Money controls clipped in ${locale}: ${clipped.join(', ')}`);
          await shot(page, `money-list-narrow-${locale}`);
        } finally {
          await page.setViewportSize(viewport);
          await page.reload();
        }
      };
      try {
        created.set('Listings', (await gql(`mutation { createListing(data: { name: "${listingName}", dealType: SALE, status: AVAILABLE }) { id } }`)).createListing.id);
        created.set('Posts', (await gql(`mutation { createPost(data: { name: ${JSON.stringify(postName)}, channel: INSTAGRAM }) { id } }`)).createPost.id);
        created.set('People', (await gql(`mutation { createPerson(data: { name: { firstName: "عينة", lastName: "تقرير" }, sourcePostId: "${created.get('Posts')}" }) { id } }`)).createPerson.id);
        await inspect('en');
        try {
          await change(page, 'ar-SA');
          await inspect('ar-SA');
        } finally {
          if (await preference(ours.verify) !== 'en') await change(page, 'en');
        }
        await inspect('en');
      } finally {
        for (const [plural, id] of [...created].reverse()) {
          await gql(`mutation { delete${plural}(filter: { id: { in: ["${id}"] } }) { id } }`);
        }
        await removeEventsAbout([...created.values()]);
      }
      const after = await Promise.all(members.map(preference));
      if (before.some((locale, i) => locale !== after[i])) throw new Error('Another member’s language changed');
    },
  }];
};

export const group = { name: 'personal-language', order: 151, steps: personalLanguageSteps };
