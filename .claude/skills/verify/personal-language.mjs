import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, untilServer, workspaceApi } from './api.mjs';

export const personalLanguageSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const { graphql } = workspaceApi({ SERVER, DEV });
  const { ours } = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8'));
  const preference = async ({ email }) => {
    const { workspaceMembers } = await graphql(OURS, `{ workspaceMembers(filter: { userEmail: { eq: ${JSON.stringify(email)} } }) { edges { node { locale } } } }`);
    return workspaceMembers.edges[0].node.locale;
  };
  const visible = (page, text) => page.getByText(text, { exact: true }).filter({ visible: true }).first();
  const checkLanguage = async (page, locale) => {
    const dir = locale === 'en' ? 'ltr' : 'rtl';
    await page.locator(`html[lang="${locale}"][dir="${dir}"]`).waitFor();
    await visible(page, locale === 'en' ? 'Properties' : 'العقارات').waitFor();
  };
  const change = async (page, locale) => {
    const english = locale === 'en';
    await page.goto(`${FRONT}/settings/experience`);
    await visible(page, english ? 'العربية' : 'English').click();
    await visible(page, english ? 'الإنجليزية' : 'Arabic').click();
    await untilServer('saved language', () => preference(ours.verify), locale);
    await checkLanguage(page, locale);
    await page.reload();
    await checkLanguage(page, locale);
  };

  return [{
    name: 'personal-language',
    async run({ page }) {
      const ids = JSON.parse(execFileSync('node', [join(DEV, 'seed.mjs'), '--ids'], { encoding: 'utf8' }));
      const members = [ours.owner, ours.dad];
      const before = await Promise.all(members.map(preference));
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
        await visible(page, english ? 'Today' : 'اليوم').click();
        await page.waitForURL(/\/page\//);
        await visible(page, english ? 'Decisions' : 'القرارات').waitFor();
        await page.getByText(english ? /^(No decisions right now|Skip)$/ : /^(مفيش قرارات دلوقتي|تخطي)$/).first().waitFor();
        await shot(page, `today-${locale}`);
      };
      await inspect('en');
      try {
        await change(page, 'ar-SA');
        await inspect('ar-SA');
      } finally {
        if (await preference(ours.verify) !== 'en') await change(page, 'en');
      }
      await inspect('en');
      const after = await Promise.all(members.map(preference));
      if (before.some((locale, i) => locale !== after[i])) throw new Error('Another member’s language changed');
    },
  }];
};

export const group = { name: 'personal-language', order: 151, steps: personalLanguageSteps };
