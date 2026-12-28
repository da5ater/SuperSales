import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { CALL, DEAL, DEAL_PAYMENT, LOGIC_FUNCTION } from 'src/ids';
import { monthlyRelease, type ReleaseChange } from 'src/jobs/accepted-release';
import { amount, createApi, egpAmount, type Money } from 'src/jobs/api';
import { canMeasureFunnel, readFunnel } from 'src/jobs/buyer-observations';
import { collectionPeriods, type CollectionDeal } from 'src/jobs/collection-gap';
import { COMMISSION_PURPOSES, confirmedPayoutIds, datedReceipt } from 'src/jobs/commission';
import { type Purpose } from 'src/jobs/deal-money';
import { readInventoryGap } from 'src/jobs/inventory-gap-read';
import { cairoDay, cairoMonth, historyStart, monthlyTarget, monthlyTargetReport } from 'src/jobs/monthly-target';
import { saveCollectionDate, type CollectionChange } from 'src/jobs/save-collection-date';
import { mayRead, readViewerAccess } from 'src/roles/viewer';

const OBJECTS = [DEAL.object, DEAL_PAYMENT.object, CALL.object];
const FIELDS = [
  { object: DEAL.object, field: DEAL.field.stage },
  { object: DEAL.object, field: DEAL.field.partnerTermsHistory },
  { object: DEAL.object, field: DEAL.field.agreedAt },
  { object: DEAL.object, field: DEAL.field.buyerExpected },
  { object: DEAL.object, field: DEAL.field.sellerExpected },
  { object: DEAL_PAYMENT.object, field: DEAL_PAYMENT.field.deal },
  { object: DEAL_PAYMENT.object, field: DEAL_PAYMENT.field.purpose },
  { object: DEAL_PAYMENT.object, field: DEAL_PAYMENT.field.amount },
  { object: DEAL_PAYMENT.object, field: DEAL_PAYMENT.field.paidAt },
  { object: DEAL_PAYMENT.object, field: DEAL_PAYMENT.field.receiptHistory },
  { object: CALL.object, field: CALL.field.outcome },
  { object: CALL.object, field: CALL.field.calledAt },
];

const MONEY = '{ amountMicros currencyCode }';
const COLLECTION_FIELDS = [DEAL.field.name, DEAL.field.updatedAt, DEAL.field.collectionDueDate, DEAL.field.collectionFollowUpDate];

const handler = async (event?: RoutePayload<CollectionChange | ReleaseChange>) => {
  const body = event?.body;
  const accept = body && typeof body === 'object' && 'acceptRelease' in body ? body : undefined;
  const edit = body && typeof body === 'object' && 'change' in body ? body : undefined;
  if (accept && edit) return { saved: false };
  const api = createApi();
  const viewer = await readViewerAccess(api);
  if (!mayRead(viewer, OBJECTS, FIELDS)) {
    return accept || edit ? { saved: false } : { report: null, inventoryGap: null };
  }
  const showCollections = COLLECTION_FIELDS.every((field) => viewer.canReadField(DEAL.object, field));
  const extra = showCollections ? ' name updatedAt collectionDueDate collectionFollowUpDate' : '';
  const now = new Date();
  const month = cairoMonth(now);
  const day = cairoDay(now);
  const today = Date.parse(day.start);
  // Twenty takes one operator per field in a filter, so the month is two filters on the same field.
  const inMonth = (field: string) => `and: [{ ${field}: { gte: "${month.start}" } }, { ${field}: { lt: "${month.end}" } }]`;
  const setting = monthlyTarget(process.env.MONTHLY_TARGET);
  const [records, payments, funnel, monthCalls] = await Promise.all([
    api.readAll<CollectionDeal & { partnerTermsHistory: string | null }>('deals', `id stage agreedAt partnerTermsHistory buyerExpected ${MONEY} sellerExpected ${MONEY}${extra}`),
    api.readAll<{ id: string; deal: { id: string } | null; purpose: Purpose; paidAt: string; amount: Money; receiptHistory: string | null }>(
      'dealPayments', `id deal { id } purpose paidAt receiptHistory amount ${MONEY}`,
      `{ ${showCollections ? '' : `paidAt: { gte: "${historyStart(month)}" }, `}purpose: { in: [${COMMISSION_PURPOSES.join(', ')}] } }`),
    canMeasureFunnel(viewer) ? readFunnel(api, viewer, now) : null,
    api.readAll<{ outcome: string | null; calledAt: string }>('calls', 'outcome calledAt', `{ ${inMonth('calledAt')} }`),
  ]);
  const throughToday = Date.parse(day.end);
  const payouts = confirmedPayoutIds(records);
  const deals = records.filter((deal) => deal.stage !== 'FELL_THROUGH');
  const distinct = new Map(payments.filter((p) => !payouts.has(p.id)).map((payment) => [payment.id, payment]));
  const receipts = [...distinct.values()].filter((p) => !p.paidAt || Date.parse(p.paidAt) < throughToday).map((p) => ({
    id: p.id,
    dealId: p.deal?.id,
    purpose: p.purpose,
    ...datedReceipt({ ...p, dealId: p.deal?.id ?? null, amount: amount(p.amount) }),
  }));
  const collections = showCollections ? collectionPeriods(month, deals, receipts, {
    canEditDue: viewer.canUpdateField(DEAL.object, DEAL.field.collectionDueDate),
    canEditFollowUp: viewer.canUpdateField(DEAL.object, DEAL.field.collectionFollowUpDate),
  }) : null;
  if (edit) {
    return { saved: Boolean(edit.change) && collections !== null && await saveCollectionDate(api, viewer, edit, collections) };
  }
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
    payments: receipts,
    monthOutcomes,
    todayOutcomes,
  });
  if (accept) {
    const release = await monthlyRelease(api, viewer, report, accept);
    return release ? { saved: true, release } : { saved: false };
  }
  const [release, inventoryGap] = await Promise.all([
    monthlyRelease(api, viewer, report),
    readInventoryGap(api, viewer, now, report.worksheet.gap),
  ]);
  return { report: { ...report, collections }, release, inventoryGap };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.monthlyTarget,
  name: 'monthly-target',
  description: 'The الهدف الشهري widget on الفلوس and حصة النهارده on اليوم: this month against the commission target, and the deals and calls it takes',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/monthly-target', httpMethod: 'POST', isAuthRequired: true },
});
