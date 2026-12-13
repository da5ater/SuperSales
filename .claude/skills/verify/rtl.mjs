// The Arabic step (features/rtl.md): a fresh browser with an English language opens the sign-in page in Arabic,
// right to left; Mohamed signs in through it and the app then follows his own member locale (Arabic lays out
// right to left), which the step reads and never writes, so it holds whatever language he picked; the
// Latin-named sample office renders inside <bdi>; and the English verify session beside it stays left to
// right. Runs in its own browser context, so it never shares a session with the other steps.
import { readFileSync } from 'node:fs';

import { OURS, workspaceApi } from './api.mjs';

// What B3 promises after sign-in: <html> follows the member's locale, Arabic right to left.
const dirOf = (locale) => (locale.startsWith('ar') ? 'rtl' : 'ltr');

const { ours: ACCOUNTS } = JSON.parse(readFileSync(new URL('../../../alameen/dev/accounts.json', import.meta.url), 'utf8'));
// Twenty's ar-SA catalog (packages/twenty-front/src/locales/ar-SA.po) for the sign-in page.
const AR = { email: 'البريد الإلكتروني', continue: 'استمر', password: 'كلمة السر', signIn: 'تسجيل الدخول' };
// Sample office with a Latin name (alameen/dev/seed.mjs).
const LATIN_OFFICE = 'Delta Homes (عينة)';

const documentIs = (page, dir, lang) =>
  page.waitForFunction(([d, l]) => document.documentElement.dir === d && document.documentElement.lang === l, [dir, lang], { timeout: 15000 })
    .catch(async () => {
      const got = await page.evaluate(() => `dir="${document.documentElement.dir}" lang="${document.documentElement.lang}"`);
      throw new Error(`expected <html dir="${dir}" lang="${lang}">, got ${got} at ${page.url()}`);
    });

export const rtlSteps = ({ FRONT, SERVER, DEV, shot, zw }) => {
  const { graphql } = workspaceApi({ SERVER, DEV });
  const memberLocale = async (email) =>
    (await graphql(OURS, `{ workspaceMembers(filter: { userEmail: { eq: ${JSON.stringify(email)} } }) { edges { node { locale } } } }`))
      .workspaceMembers.edges[0]?.node.locale;

  return [
    {
      name: 'arabic-rtl',
      async run({ page, expect }) {
        await documentIs(page, 'ltr', 'en');
        const before = await memberLocale(ACCOUNTS.owner.email);
        const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
        try {
          const ar = await context.newPage();
          ar.setDefaultTimeout(20000);
          await ar.goto(`${FRONT}/welcome`);
          await documentIs(ar, 'rtl', 'ar-SA');
          await ar.getByPlaceholder(zw(AR.email)).fill(ACCOUNTS.owner.email);
          await shot(ar, 'arabic-rtl-sign-in');
          await ar.getByRole('button', { name: AR.continue, exact: true }).click();
          await ar.getByPlaceholder(zw(AR.password)).fill(ACCOUNTS.owner.password);
          await ar.getByRole('button', { name: AR.signIn, exact: true }).click();
          try { await ar.getByPlaceholder(zw(AR.password)).waitFor({ state: 'hidden', timeout: 15000 }); }
          catch { throw new Error(`the Arabic sign-in did not complete at ${ar.url()}`); }
          await ar.getByText('المكاتب', { exact: true }).first().click();
          await ar.waitForURL(/\/objects\/companies/);
          await documentIs(ar, dirOf(before), before);
          await expect(ar.locator('bdi', { hasText: LATIN_OFFICE }).first(), `${LATIN_OFFICE} inside <bdi> on المكاتب`);
          await shot(ar, 'arabic-rtl-offices');
          // A grid page (الفلوس, B11) right to left: every widget lies inside the page, none pushed off its edge.
          await ar.getByText('الفلوس', { exact: true }).first().click();
          await ar.waitForURL(/\/page\//);
          const titles = ['العمولة الباقية', 'العربون', 'نصيب الوسطاء', 'الصفقات حسب التحصيل', 'العمولة الباقية حسب المرحلة'];
          for (const title of titles) await ar.getByText(title, { exact: true }).first().waitFor();
          const width = ar.viewportSize().width;
          const outside = [];
          for (const title of titles) {
            const box = await ar.getByText(title, { exact: true }).first().boundingBox();
            if (!box || box.x < 0 || box.x + box.width > width) outside.push(`${title} at x=${box ? Math.round(box.x) : '?'}`);
          }
          if (outside.length) throw new Error(`on الفلوس right to left, widgets lie outside the ${width}px page: ${outside.join(', ')}`);
          await shot(ar, 'arabic-rtl-money');
        } finally {
          await context.close();
        }
        const after = await memberLocale(ACCOUNTS.owner.email);
        if (after !== before) throw new Error(`${ACCOUNTS.owner.email} locale went from ${before} to ${after}`);
        await documentIs(page, 'ltr', 'en');
        console.log(`     fresh browser: rtl ar-SA; ${ACCOUNTS.owner.email} ${after} ${dirOf(after)}; ${LATIN_OFFICE} in <bdi>; verify session ltr en`);
      },
    },
  ];
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'rtl', order: 150, steps: rtlSteps };
