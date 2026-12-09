// Steps for what Vivia answers from (features/listing-media.md): the sample flat listing's فيفيا tab, and the
// privacy boundary run against the stack. Reads the seed's sample (alameen/dev/seed.mjs) and writes nothing.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

// The seed's fixed ids: the flat listing and its media, post and questions.
const sample = (object, row) => `a1a00000-0000-4000-8000-${String(object).padStart(6, '0')}${String(row).padStart(6, '0')}`;
export const SAMPLE_LISTING = sample(3, 1);
const PHOTOS = ['ريسبشن (عينة)', 'أوضة نوم (عينة)', 'مطبخ (عينة)', 'حمام (عينة)', 'فيو (عينة)', 'العمارة من برة (عينة)'];
const PAPER = 'عقد الشقة (عينة)';
const POST = 'ريل شقة وسط البلد (عينة)';
const QUESTIONS = ['الشقة فيها عداد غاز؟ (عينة)', 'ينفع تقسيط على ٥ سنين؟ (عينة)'];

export const listingMediaSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const APP = join(DEV, '../../packages/twenty-apps/alameen');
  const visible = async (page, text, what) => {
    try { await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }); }
    catch { throw new Error(`expected: ${what}`); }
  };

  return [
    {
      // The tab lists the six photos in shot order, never the paper scan, the post with its link and both
      // questions, one with no answer. A reload first, so every row comes from the server.
      name: 'listing-vivia-tab',
      async run({ page }) {
        await page.goto(`${FRONT}/object/listing/${SAMPLE_LISTING}`);
        await page.reload();
        await page.getByRole('tab', { name: 'فيفيا' }).or(page.getByText('فيفيا', { exact: true })).first().click();
        for (const name of PHOTOS) await visible(page, name, `the photos table lists ${name}`);
        if (await page.getByText(PAPER, { exact: true }).count()) throw new Error('the فيفيا tab shows the internal paper scan');
        const order = await Promise.all(PHOTOS.map(async (name) => (await page.getByText(name, { exact: true }).first().boundingBox()).y));
        if (order.some((y, i) => i > 0 && y < order[i - 1])) throw new Error(`the photos are not in shot order: ${PHOTOS.join(', ')} at y ${order.join(', ')}`);
        await visible(page, POST, 'the posts table lists the sample post');
        await visible(page, 'example.com', 'the post shows its link');
        for (const question of QUESTIONS) await visible(page, question, `the questions table lists ${question}`);
        await visible(page, 'أيوه، عداد غاز متركب', 'the answered question shows its answer');
        if ((await page.locator('html').getAttribute('dir')) !== 'rtl') throw new Error('the page is not right-to-left');
        await shot(page, 'listing-vivia-tab');
      },
    },
    {
      // The unit test of the boundary (every private sentinel kept out, every sayable one in), then the same
      // query Vivia will use, run against the sample listing: no private column comes back.
      name: 'vivia-context-boundary',
      async run() {
        const workspace = execFileSync(join(DEV, 'workspace-id.sh'), ['ours'], { encoding: 'utf8' }).trim();
        const token = execFileSync(join(DEV, 'workspace-key.sh'), [workspace], { encoding: 'utf8' }).trim();
        const out = execFileSync('yarn', ['vitest', 'run', 'src/vivia'], {
          cwd: APP,
          encoding: 'utf8',
          env: { ...process.env, VIVIA_LIVE_LISTING: SAMPLE_LISTING, TWENTY_API_URL: SERVER, TWENTY_APP_ACCESS_TOKEN: token },
        });
        const summary = out.split('\n').filter((l) => /Tests |✓|×|\{"media"/.test(l));
        console.log(summary.map((l) => `     ${l.trim()}`).join('\n'));
        if (!/Tests\s+\d+ passed/.test(out) || /failed|skipped/.test(summary.join('\n'))) throw new Error('the vivia boundary tests did not all pass');
      },
    },
  ];
};
