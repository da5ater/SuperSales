// Steps for الفلوس and القمع (features/reports.md): two standalone pages of Twenty chart widgets. Each number
// on the page is compared with a GraphQL aggregate over the same filter, after a reload, and a payment made
// through the API moves the money widget after a deal-money run. Every probe name is unique per run and
// cleanup-reports soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
// Twenty's short amount format: 83000 reads 83k, 1250000 reads 1.3m.
const short = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(n));

export const reportsSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  const probe = { deal: `صفقة تقارير تجربة ${run}`, payment: `دفعة تقارير تجربة ${run}` };
  const ids = { deal: null, payment: null };
  const { graphql, runJob, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);

  // A page of the menu, opened by its label and read after a reload (nothing from the client cache).
  const openReport = async (page, label) => {
    await page.goto(FRONT);
    await page.getByText(label, { exact: true }).first().click();
    await page.waitForURL(/\/page\//);
    const url = page.url();
    await page.goto(url);
    await page.reload();
    await page.getByText(label, { exact: true }).filter({ visible: true }).first().waitFor();
  };
  // The widget's card: the smallest element holding its title and, inside it, the value.
  const widget = (page, title) => page.locator('[data-widget-title]').filter({ hasText: title });

  const steps = [];
  steps.cleanup = async () => {};
  return steps;
};
