import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';
import { validate as isUuid } from 'uuid';

import { DEAL, DEAL_PAYMENT, uid } from 'src/ids';
import { amount, createApi, createOnce, egpAmount, egpMoney, FOREIGN, guardOn, type Money } from 'src/jobs/api';
import {
  commissionFields, commissionMoney, confirmedPayoutIds, isFuturePayment, receiptEvidence,
  type CommissionDeal, type CommissionPayment, type CommissionRequest, type CommissionResponse, type CommissionSide,
} from 'src/jobs/commission';
import { type Purpose, type Side, type Stage } from 'src/jobs/deal-money';
import { STANDARD } from 'src/make-it-ours/state';
import { readViewerAccess, type ViewerAccess } from 'src/roles/viewer';

type Api = ReturnType<typeof createApi>;
type Change = Exclude<CommissionRequest, { action?: 'read' }>;
type Person = { name: { firstName: string | null; lastName: string | null } | null };
type Deal = {
  buyer?: Person | null;
  seller?: Person | null;
  partnerTermsHistory: string | null;
  id: string;
  name: string | null;
  stage: Stage;
  updatedAt: string;
  soldPrice: Money;
  buyerPercent: number;
  sellerPercent: number;
  buyerAgreedAmount: Money;
  sellerAgreedAmount: Money;
};
type Payment = {
  id: string;
  dealId: string | null;
  purpose: Purpose | null;
  amount: Money;
  paidAt: string;
  updatedAt: string;
  receiptHistory: string | null;
};

const MONEY = '{ amountMicros currencyCode }';
const DEAL_FIELDS = `id name stage updatedAt partnerTermsHistory soldPrice ${MONEY} buyerPercent sellerPercent buyerAgreedAmount ${MONEY} sellerAgreedAmount ${MONEY}`;
const PAYMENT_FIELDS = `id dealId purpose amount ${MONEY} paidAt updatedAt receiptHistory`;
const D = DEAL.field;
const P = DEAL_PAYMENT.field;
const maySee = (viewer: ViewerAccess) =>
  viewer.canRead(DEAL.object) && viewer.canRead(DEAL_PAYMENT.object) &&
  [D.name, D.stage, D.updatedAt, D.partnerTermsHistory, D.soldPrice, D.buyerPercent, D.buyerAgreedAmount, D.sellerPercent, D.sellerAgreedAmount]
    .every((id) => viewer.canReadField(DEAL.object, id)) &&
  [P.deal, P.purpose, P.amount, P.paidAt, P.updatedAt, P.receiptHistory]
    .every((id) => viewer.canReadField(DEAL_PAYMENT.object, id));

const mayChange = (viewer: ViewerAccess, change: Change) => {
  const fields = [
    D.buyerExpected, D.buyerCollected, D.buyerUncollected, D.buyerCollection,
    D.sellerExpected, D.sellerCollected, D.sellerUncollected, D.sellerCollection,
    D.commissionCollection, D.commissionUncollected, D.depositAt, D.depositAmount,
  ];
  if (change.action === 'terms') fields.push(D[`${change.side}Percent`], D[`${change.side}AgreedAmount`]);
  if (!viewer.canUpdate(DEAL.object) || !fields.every((id) => viewer.canUpdateField(DEAL.object, id))) return false;
  if (change.action === 'terms') return true;
  const payment = change.action === 'add' ? [P.name, P.deal, P.purpose, P.amount, P.paidAt] : [P.amount, P.receiptHistory];
  return viewer.canUpdate(DEAL_PAYMENT.object) && payment.every((id) => viewer.canUpdateField(DEAL_PAYMENT.object, id));
};

const validAmount = (n: number) => Number.isSafeInteger(n) && n >= 0 && Number.isSafeInteger(n * 1_000_000);
const validPayment = (purpose: Purpose | null): purpose is CommissionPayment['purpose'] =>
  purpose === 'BUYER_COMMISSION' || purpose === 'SELLER_COMMISSION' || purpose === 'DEPOSIT';

const valid = (change: Change) => {
  if (!isUuid(change.dealId)) return false;
  if (change.action === 'terms') {
    const { percent, agreed, side } = change;
    return (side === 'buyer' || side === 'seller') && Number.isFinite(percent) && percent >= 0 && percent <= 100 &&
      Number(percent.toFixed(2)) === percent && (agreed === null || validAmount(agreed));
  }
  if (!isUuid(change.id) || !validAmount(change.amount)) return false;
  if (change.action === 'add') {
    if (typeof change.paidAt !== 'string') return false;
    const date = new Date(change.paidAt);
    return validPayment(change.purpose) && change.amount > 0 &&
      Number.isFinite(date.getTime()) && date.toISOString() === change.paidAt && !isFuturePayment(change.paidAt);
  }
  return isUuid(change.paymentId) &&
    ((change.action === 'correct' && change.amount > 0) || (change.action === 'reverse' && change.amount === 0));
};

const project = (deal: Deal, payments: Payment[]) => commissionMoney({
  stage: deal.stage,
  soldPrice: amount(deal.soldPrice),
  terms: {
    buyer: { percent: deal.buyerPercent, agreed: amount(deal.buyerAgreedAmount) },
    seller: { percent: deal.sellerPercent, agreed: amount(deal.sellerAgreedAmount) },
  },
}, payments.map((p) => ({ ...p, amount: amount(p.amount) })));

const card = (deal: Deal, payments: Payment[]): CommissionDeal => {
  const money = project(deal, payments);
  const side = (key: Side): CommissionSide => {
    const name = deal[key]?.name;
    const personName = [name?.firstName, name?.lastName].join(' ').trim();
    const agreed = egpAmount(deal[`${key}AgreedAmount`]);
    return {
      ...money[key], percent: deal[`${key}Percent`], agreed, personName,
      source: agreed !== null ? 'agreed' : money[key].expected === null ? 'unknown' : 'percent',
    };
  };
  return {
    id: deal.id, name: deal.name || deal.id, updatedAt: deal.updatedAt, soldPrice: egpAmount(deal.soldPrice),
    buyer: side('buyer'), seller: side('seller'),
    ...((money.buyer.uncertain || money.seller.uncertain) && { uncertain: true }),
    payments: payments.flatMap<CommissionPayment>(({ id, purpose, amount, paidAt, updatedAt, receiptHistory }) => {
      const value = egpAmount(amount);
      if (!validPayment(purpose) || value === null) return [];
      return [{ id, purpose, amount: value, paidAt, updatedAt, ...receiptEvidence(value, receiptHistory) }];
    }).sort((a, b) => Date.parse(b.paidAt) - Date.parse(a.paidAt)),
  };
};

const board = async (api: Api, fields: string): Promise<CommissionDeal[]> => {
  const [deals, payments] = await Promise.all([
    api.readAll<Deal>('deals', fields),
    api.readAll<Payment>('dealPayments', PAYMENT_FIELDS),
  ]);
  const payouts = confirmedPayoutIds(deals);
  const byDeal = new Map<string, Payment[]>();
  for (const payment of payments) {
    if (!payment.dealId || payouts.has(payment.id)) continue;
    const rows = byDeal.get(payment.dealId) ?? [];
    rows.push(payment);
    byDeal.set(payment.dealId, rows);
  }
  return deals.filter((deal) => deal.stage !== 'FELL_THROUGH').map((deal) => card(deal, byDeal.get(deal.id) ?? []));
};

const receiptName = {
  BUYER_COMMISSION: 'عمولة المشتري',
  SELLER_COMMISSION: 'عمولة البايع',
  DEPOSIT: 'عربون',
};

const record = async (api: Api, deal: Deal, change: Exclude<Change, { action: 'terms' }>) => {
  if (change.action === 'add') {
    const { id, amount, paidAt, purpose } = change;
    const payment = {
      id, dealId: deal.id, purpose, paidAt, amount: egpMoney(amount), name: `${receiptName[purpose]} ← ${deal.name || deal.id}`,
    };
    await createOnce(api, 'DealPayment', 'DealPayments', [payment]);
    return true;
  }

  const [row] = await api.readWhereIn<Payment>('dealPayments', PAYMENT_FIELDS, 'id', [change.paymentId]);
  if (!row || row.dealId !== deal.id || !validPayment(row.purpose) || row.purpose === 'DEPOSIT') return false;
  const before = egpAmount(row.amount);
  const { history } = receiptEvidence(before, row.receiptHistory);
  if (!history || before === null || isFuturePayment(row.paidAt)) return false;
  const prior = history.find((entry) => entry.id === change.id);
  if (prior) return prior.after === change.amount;
  if (row.updatedAt !== change.updatedAt || before <= 0 || before === change.amount) return false;
  const entry = { id: change.id, at: new Date().toISOString(), before, after: change.amount };
  const value = { amount: egpMoney(change.amount), receiptHistory: JSON.stringify([...history, entry]) };
  return await api.updateByValue('DealPayment', 'DealPayments', [{ id: row.id, value }], (patch) => patch, guardOn(row.updatedAt)) === 1;
};

const save = async (api: Api, change: Change, fields: string) => {
  const deals = await api.readAll<Deal>('deals', fields);
  const deal = deals.find((row) => row.id === change.dealId);
  if (!deal || deal.stage === 'FELL_THROUGH') return false;
  const payouts = confirmedPayoutIds(deals);
  if (change.action === 'add' && payouts.has(change.id)) return false;
  if ('paymentId' in change && payouts.has(change.paymentId)) return false;
  const terms: Partial<Deal> = {};
  if (change.action === 'terms') {
    const { side, percent, agreed } = change;
    const current = amount(deal[`${side}AgreedAmount`]);
    if (current === FOREIGN) return false;
    if (deal.updatedAt !== change.updatedAt) return deal[`${side}Percent`] === percent && current === agreed;
    terms[`${side}Percent`] = percent;
    terms[`${side}AgreedAmount`] = egpMoney(agreed);
  } else if (!await record(api, deal, change)) return false;

  const payments = (await api.readWhereIn<Payment>('dealPayments', PAYMENT_FIELDS, 'dealId', [deal.id])).filter((p) => !payouts.has(p.id));
  if (change.action === 'add') {
    const row = payments.find((p) => p.id === change.id);
    if (!row || row.purpose !== change.purpose || Date.parse(row.paidAt) !== Date.parse(change.paidAt)) return false;
    const value = egpAmount(row.amount);
    const { history } = receiptEvidence(value, row.receiptHistory);
    if (!history) return false;
    const original = history[0]?.before ?? value;
    if (original !== change.amount) return false;
  }
  const value = { ...terms, ...commissionFields(project({ ...deal, ...terms }, payments)) };
  const written = await api.updateByValue('Deal', 'Deals', [{ id: deal.id, value }], (patch) => patch, guardOn(deal.updatedAt));
  if (!written && change.action !== 'terms') return 'retry';
  return written === 1;
};

const handler = async ({ body }: RoutePayload<CommissionRequest>): Promise<CommissionResponse> => {
  const api = createApi();
  const viewer = await readViewerAccess(api);
  if (!maySee(viewer)) return { deals: null, error: 'forbidden' };
  const person = STANDARD.person;
  const names = viewer.canRead(person.object) && viewer.canReadField(person.object, person.fields.name);
  const fields = DEAL_FIELDS + ['buyer', 'seller'].filter((side) => names && viewer.canReadField(DEAL.object, side === 'buyer' ? D.buyer : D.seller))
    .map((side) => ` ${side} { name { firstName lastName } }`).join('');
  if (body && body.action !== undefined && body.action !== 'read') {
    if (!('dealId' in body)) return { deals: null, error: 'invalid' };
    if (!valid(body)) return { deals: null, error: 'invalid' };
    if (!mayChange(viewer, body)) return { deals: null, error: 'forbidden' };
    const saved = await save(api, body, fields);
    if (saved !== true) return { deals: null, error: saved === 'retry' ? 'retry' : 'conflict' };
  }
  return { deals: await board(api, fields) };
};

export default defineLogicFunction({
  universalIdentifier: uid('logicFunction.commission'),
  name: 'commission',
  description: 'Read and reconcile incoming deal commission and dated receipts',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/commission', httpMethod: 'POST', isAuthRequired: true },
});
