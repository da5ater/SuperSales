// Steps for صحة الأقسام on اليوم (features/health.md). A live step opens اليوم, sets a marker on the window and waits
// for the widget's own signal that its stream is up; the marker still being there afterwards proves the page was
// never reloaded.
import { randomUUID } from 'node:crypto';

import { OURS, untilServer, workspaceApi } from './api.mjs';
import { openToday } from './today.mjs';

const LIVE_MS = 10_000;
const HOLD_SECONDS = 30;
const MODULES = ['crm', 'vivia', 'deals', 'posts', 'groups', 'system'];
const CHIPS = ['سليم', 'متأخر', 'واقع', 'موقوف', 'مش معروف'];
const MATCHING = 'crm.matching';

export const healthSteps = ({ SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, runJob } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);

  const marker = async (page) => page.evaluate((value) => { window.__healthMarker = value; }, run);
  const markerKept = async (page, what) => {
    if ((await page.evaluate(() => window.__healthMarker)) !== run) throw new Error(`${what}: the page was reloaded, so this was not live`);
  };
  const openLive = async (page) => {
    await openToday(page);
    await page.locator('[data-testid="health-live"]').waitFor({ state: 'visible', timeout: 30000 });
    await marker(page);
  };
  const shows = async (locator, what, timeout = LIVE_MS) => {
    try { await locator.first().waitFor({ state: 'visible', timeout }); }
    catch { throw new Error(`${what} did not show within ${timeout} ms with no reload`); }
  };
  const switchButton = (page, ref) => page.locator(`[data-testid="switch-${ref}"]`);
  const nightlyRow = async () =>
    (await gql('{ jobRuns(filter: { jobKey: { eq: "crm.matchNightly" } }, first: 1) { edges { node { id status startedAt stopRequestedBy } } } }')).jobRuns.edges[0]?.node ?? null;

  // Every switch this pass touched back on, with a new version so no page acts on the old one.
  const switchesOn = async () =>
    gql(`mutation { updateOpsSwitches(filter: { switchKey: { eq: "${MATCHING}" }, off: { eq: true } }, data: { off: false, version: "${randomUUID()}" }) { id } }`);

  return Object.assign(
    [
      {
        // One card per module with a state chip, and the backup's line while the box does not report it yet.
        name: 'health-card',
        async run({ page }) {
          await openLive(page);
          for (const module of MODULES) {
            await shows(page.locator(`[data-testid="health-module-${module}"]`), `the ${module} card`);
            const chip = (await page.locator(`[data-testid="health-state-${module}"]`).innerText()).trim();
            if (!CHIPS.includes(chip)) throw new Error(`the ${module} chip reads "${chip}"`);
          }
          await shows(page.locator('[data-testid="health-module-system"]').getByText('لسه مبتبلغش'), 'the backup line');
          await shows(switchButton(page, MATCHING), 'the المطابقة switch');
          await shot(page, 'health-cards');
        },
      },
      {
        // match-nightly held 30 s; المطابقة off in the widget, with its confirm: the run ends STOPPED, named by the
        // switch, and the next run is refused with { paused }; then the switch goes back on in the widget.
        name: 'switch-stops-run',
        async run({ page }) {
          await openLive(page);
          const button = switchButton(page, MATCHING);
          const reads = (text) => button.filter({ hasText: text });
          await shows(reads('شغّال'), 'المطابقة on');
          const before = await nightlyRow();
          const job = runJob('match-nightly', { holdSeconds: HOLD_SECONDS });
          job.catch(() => {});
          await untilServer(
            'match-nightly to start a new run',
            async () => {
              const now = await nightlyRow();
              return now?.status === 'RUNNING' && now.startedAt !== before?.startedAt ? now : null;
            },
            (got) => got !== null,
          );
          await button.click();
          await shows(page.locator('[data-testid="switch-confirm"]'), 'the confirm in the card');
          await shot(page, 'health-confirm');
          await page.locator('[data-testid="switch-confirm"]').click();
          await shows(reads('موقوف'), 'المطابقة off');
          const answer = await job;
          if (answer?.stopped !== true) throw new Error(`match-nightly answered ${JSON.stringify(answer)}, not { stopped: true }`);
          const after = await nightlyRow();
          if (after.status !== 'STOPPED' || after.stopRequestedBy !== 'مفتاح: المطابقة') throw new Error(`the row reads ${JSON.stringify(after)}`);
          const again = await runJob('match-nightly', {});
          if (again?.paused !== MATCHING) throw new Error(`match-nightly with المطابقة off answered ${JSON.stringify(again)}, not { paused: '${MATCHING}' }`);
          await shot(page, 'health-switch-off');
          await button.click();
          await shows(reads('شغّال'), 'المطابقة back on');
          await markerKept(page, 'صحة الأقسام');
        },
      },
      {
        name: 'cleanup-health',
        async run({ page }) {
          await switchesOn();
          await openToday(page);
          await shows(switchButton(page, MATCHING).filter({ hasText: 'شغّال' }), 'المطابقة on after cleanup', 30000);
        },
      },
    ],
    { cleanup: switchesOn },
  );
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'health', order: 186, steps: healthSteps };
