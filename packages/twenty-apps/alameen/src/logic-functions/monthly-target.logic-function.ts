import { defineLogicFunction } from 'twenty-sdk/define';

import { CALL, DEAL, DEAL_PAYMENT, LOGIC_FUNCTION } from 'src/ids';
import { amount, createApi, egpAmount, type Money } from 'src/jobs/api';
import { canMeasureFunnel, readFunnel } from 'src/jobs/buyer-observations';
import { COMMISSION_PURPOSES, datedReceipt } from 'src/jobs/commission';
import { type Purpose } from 'src/jobs/deal-money';
import { readInventoryGap } from 'src/jobs/inventory-gap-read';
import { cairoDay, cairoMonth, historyStart, monthlyTarget, monthlyTargetReport } from 'src/jobs/monthly-target';
import { mayRead, readViewerAccess } from 'src/roles/viewer';

const OBJECTS = [DEAL.object, DEAL_PAYMENT.object, CALL.object];
const FIELDS = [
  { object: DEAL.object, field: DEAL.field.stage },
  { object: DEAL.object, field: DEAL.field.agreedAt },
  { object: DEAL.object, field: DEAL.field.buyerExpected },
  { object: DEAL.object, field: DEAL.field.sellerExpected },
  { object: DEAL_PAYMENT.object, field: DEAL_PAYMENT.field.deal },
  { object: DEAL_PAYMENT.object, field: DEAL_PAYMENT.field.purpose },
  { object: DEAL_PAYMENT.object, field: DEAL_PAYMENT.field.amount },
  { object: DEAL_PAYMENT.object, field: DEAL_PAYMENT.field.paidAt },
  { object: CALL.object, field: CALL.field.outcome },
  { object: CALL.object, field: CALL.field.calledAt },
];

const MONEY = '{ amountMicros currencyCode }';
type DealRow = { id: string; stage: string; agreedAt: string | null; buyerExpected: Money; sellerExpected: Money };

// POST /s/monthly-target: الهدف الشهري on الفلوس with its شهر بشهر table, and حصة النهارده on اليوم, `{ report }`.
// Null for a caller whose role may not read deals,
// payments or calls (the route runs with the caller's role).
const handler = async () => {
  const api = createApi();
  const viewer = await readViewerAccess(api);
  if (!mayRead(viewer, OBJECTS, FIELDS)) return { report: null, inventoryGap: null };
  const now = new Date();
  const month = cairoMonth(now);
  const today = Date.parse(cairoDay(now).start);
  // Twenty takes one operator per field in a filter, so the month is two filters on the same field.
  const inMonth = (field: string) => `and: [{ ${field}: { gte: "${month.start}" } }, { ${field}: { lt: "${month.end}" } }]`;
  const setting = monthlyTarget(process.env.MONTHLY_TARGET);
  const [deals, payments, funnel, monthCalls] = await Promise.all([
    api.readAll<DealRow>('deals', `id stage agreedAt buyerExpected ${MONEY} sellerExpected ${MONEY}`, '{ stage: { neq: FELL_THROUGH } }'),
    // the commission payments of the months شهر بشهر shows; this month's total is its newest row
    api.readAll<{ id: string; deal: { id: string } | null; purpose: Purpose; paidAt: string; amount: Money }>('dealPayments', `id deal { id } purpose paidAt amount ${MONEY}`,
      `{ paidAt: { gte: "${historyStart(month)}" }, purpose: { in: [${COMMISSION_PURPOSES.join(', ')}] } }`),
    canMeasureFunnel(viewer) ? readFunnel(api, viewer, now) : null,
    api.readAll<{ outcome: string | null; calledAt: string }>('calls', 'outcome calledAt', `{ ${inMonth('calledAt')} }`),
  ]);
  const monthOutcomes: Record<string, number> = {};
  const todayOutcomes: Record<string, number> = {};
  for (const { outcome, calledAt } of monthCalls) {
    if (!outcome) continue;
    monthOutcomes[outcome] = (monthOutcomes[outcome] ?? 0) + 1;
    if (Date.parse(calledAt) >= today) todayOutcomes[outcome] = (todayOutcomes[outcome] ?? 0) + 1;
  }
  const report = monthlyTargetReport({
    ...setting,
    history: funnel?.history,
    targetInvalid: setting.invalid,
    month,
    deals: deals.map((deal) => ({ id: deal.id, stage: deal.stage, agreedAt: deal.agreedAt, expected: (egpAmount(deal.buyerExpected) ?? 0) + (egpAmount(deal.sellerExpected) ?? 0) })),
    payments: [...new Map(payments.map((payment) => [payment.id, payment])).values()].map((p) => ({
      id: p.id,
      dealId: p.deal?.id,
      ...datedReceipt({ dealId: p.deal?.id ?? null, purpose: p.purpose, amount: amount(p.amount), paidAt: p.paidAt }),
    })),
    monthOutcomes,
    todayOutcomes,
  });
  return { report, inventoryGap: await readInventoryGap(api, viewer, now, report.worksheet.gap) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.monthlyTarget,
  name: 'monthly-target',
  description: 'The الهدف الشهري widget on الفلوس and حصة النهارده on اليوم: this month against the commission target, and the deals and calls it takes',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/monthly-target', httpMethod: 'POST', isAuthRequired: true },
});
