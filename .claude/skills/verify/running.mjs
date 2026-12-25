// Steps for شغال دلوقتي on اليوم (features/running.md). A live step opens اليوم, sets a marker on the window, starts
// or writes a run through the API and waits for its card with no reload: the marker still being there afterwards
// proves the page was never reloaded.
import { OURS, untilServer, workspaceApi } from './api.mjs';
import { agentWork, openToday } from './today.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const LIVE_MS = 10_000;
const HOLD_SECONDS = 60;

export const runningSteps = ({ SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, runJob } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const probes = [];

  const marker = async (page) => page.evaluate((value) => { window.__runningMarker = value; }, run);
  const markerKept = async (page, what) => {
    if ((await page.evaluate(() => window.__runningMarker)) !== run) throw new Error(`${what}: the page was reloaded, so this was not live`);
  };
  // اليوم fresh, then the widget's own signal that its jobRun stream is up (not a sleep).
  const openLive = async (page) => {
    await openToday(page);
    await agentWork(page);
    await page.locator('[data-testid="running-now-live"]').waitFor({ state: 'visible', timeout: 30000 });
    await marker(page);
  };
  const card = (page, id, state) => page.locator(`[data-testid="running-${id}-${state}"]`);
  const shows = async (locator, what, timeout = LIVE_MS) => {
    try { await locator.first().waitFor({ state: 'visible', timeout }); }
    catch { throw new Error(`${what} did not show within ${timeout} ms with no reload`); }
  };
  const nightlyRow = async () =>
    (await gql('{ jobRuns(filter: { jobKey: { eq: "crm.matchNightly" } }, first: 1) { edges { node { id status startedAt stopRequestedBy } } } }')).jobRuns.edges[0]?.node ?? null;

  const removeProbes = async () => {
    if (probes.length) await gql(`mutation { deleteJobRuns(filter: { id: { in: ${JSON.stringify(probes)} }, ${ANY_STATE} }) { id } }`);
  };

  const steps = [
    {
      // match-nightly held open 60 s: its card shows with the step line and أوقف, live; أوقف asks it to stop, the card
      // says بيوقف… then turns grey STOPPED, the function answers { stopped: true } and the row names the verify user.
      name: 'running-stop',
      async run({ page }) {
        await openLive(page);
        const before = await nightlyRow();
        const job = runJob('match-nightly', { holdSeconds: HOLD_SECONDS });
        job.catch(() => {});
        const row = await untilServer(
          'match-nightly to start a new run',
          async () => {
            const now = await nightlyRow();
            return now?.status === 'RUNNING' && now.startedAt !== before?.startedAt ? now : null;
          },
          (got) => got !== null,
        );
        await shows(card(page, row.id, 'running'), 'the running card of match-nightly');
        await shows(page.locator(`[data-testid="running-${row.id}-running"]`).getByText(/Waiting \d+ of 60 seconds/), 'its step line');
        await shot(page, 'running-card');
        await page.locator(`[data-testid="running-stop-${row.id}"]`).click();
        await shows(page.locator(`[data-testid="running-stopping-${row.id}"]`), 'بيوقف… on the card');
        await shows(card(page, row.id, 'stopped'), 'the grey STOPPED card', 15_000);
        await markerKept(page, 'Running now');
        const answer = await job;
        if (answer?.stopped !== true) throw new Error(`match-nightly answered ${JSON.stringify(answer)}, not { stopped: true }`);
        const after = await nightlyRow();
        if (after.status !== 'STOPPED' || !after.stopRequestedBy) throw new Error(`the row reads ${JSON.stringify(after)}`);
        await shot(page, 'running-stopped');
      },
    },
    {
      // A RUNNING row whose last beat is 5 minutes old, of a job no module declares: it still shows, under its own
      // name, red with مش بيرد, and has no أوقف.
      name: 'running-dead',
      async run({ page }) {
        await openLive(page);
        const ago = new Date(Date.now() - 5 * 60_000).toISOString();
        const name = `شغلانة تجربة ${run}`;
        const { createJobRun } = await gql(`mutation { createJobRun(data: { name: ${JSON.stringify(name)}, module: "crm", jobKey: "crm.verifyProbe", status: RUNNING,
          startedAt: "${ago}", heartbeatAt: "${ago}" }) { id } }`);
        probes.push(createJobRun.id);
        await shows(card(page, createJobRun.id, 'dead'), 'the red card of a run that stopped beating');
        await shows(card(page, createJobRun.id, 'dead').getByText('Unresponsive'), 'Unresponsive');
        await shows(card(page, createJobRun.id, 'dead').getByText(name), 'its own name');
        if (await page.locator(`[data-testid="running-stop-${createJobRun.id}"]`).count()) throw new Error('a job no module declares offers أوقف');
        await markerKept(page, 'Running now');
        await shot(page, 'running-dead');
      },
    },
    {
      name: 'cleanup-running',
      async run({ page }) {
        await removeProbes();
        await openToday(page);
        await agentWork(page);
        await page.locator('[data-testid="running-now-live"], [data-testid="running-now"]')
          .locator(':scope > [data-testid^="running-"]').first().waitFor({ state: 'visible', timeout: 30000 });
        for (const id of probes) if (await page.locator(`[data-testid^="running-${id}-"]`).count()) throw new Error(`the card of ${id} is still on اليوم after cleanup`);
      },
    },
  ];

  return Object.assign(steps, { cleanup: removeProbes });
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'running', order: 185, steps: runningSteps };
