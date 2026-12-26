import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';
import { validate } from 'uuid';

import { DEAL, DEAL_B73, DEAL_PAYMENT, LISTING, LISTING_SHARE, OPS_EVENT, uid } from 'src/ids';
import { amount, createApi, createOnce, egpAmount, egpMoney, guardOn, type Money } from 'src/jobs/api';
import { commissionMoney, commissionTotals } from 'src/jobs/commission';
import { partnerMoney, type Purpose, type Stage } from 'src/jobs/deal-money';
import { settlementEvidence, type PartnerRequest, type PartnerResponse, type PartnerRow } from 'src/jobs/partner-balance';
import { type Agreement, overridePartner, partnerTerms } from 'src/jobs/partner-terms';
import { STANDARD } from 'src/make-it-ours/state';
import { readViewerAccess, type ViewerAccess } from 'src/roles/viewer';

type Api = ReturnType<typeof createApi>;
type Deal = Parameters<typeof partnerTerms>[0] & {
  id: string;
  name: string | null;
  stage: Stage;
  soldPrice: Money;
  buyerPercent: number;
  sellerPercent: number;
  buyerAgreedAmount: Money;
  sellerAgreedAmount: Money;
  listing: { name: string | null } | null;
  partnerOffice: { name: string | null } | null;
  realtorSharePercent: number | null;
};
type Payment = { id: string; dealId: string; paidAt: string; amount: Money; purpose: Purpose | null };
type Message = {
  id: string; subjectId: string; occurredAt: string; eventType: string;
  payload: { conversationId: string; source: string; text: string; simulated: boolean } | null;
};
type Change = Exclude<PartnerRequest, { action: 'read' }>;
const D = DEAL.field;
const P = DEAL_PAYMENT.field;
const E = OPS_EVENT.field;
const S = LISTING_SHARE.field;
const eventFields = [E.name, E.eventType, E.module, E.version, E.subjectObject, E.subjectId, E.occurredAt, E.payload];
const readable: [string, string[]][] = [
  [DEAL.object, [D.name, D.updatedAt, D.agreedAt, D.stage, D.listing, D.partnerOffice, D.partnerSharePercent,
    D.partnerTermsHistory, D.realtorSharePercent, D.soldPrice, D.buyerPercent, D.sellerPercent, D.buyerAgreedAmount,
    D.sellerAgreedAmount, D.partnerShareAmount, D.realtorShareAmount, DEAL_B73.partnerPaidAmount, DEAL_B73.partnerOwedAmount]],
  [DEAL_PAYMENT.object, [P.deal, P.purpose, P.amount, P.paidAt]],
  [LISTING_SHARE.object, [S.listing, S.office, S.sharePercent, S.sharedAt]],
  [LISTING.object, [LISTING.field.name]],
  [STANDARD.company.object, [STANDARD.company.fields.name]],
  [OPS_EVENT.object, eventFields],
];
const writable: [string, string[]][] = [
  [DEAL.object, [D.partnerSharePercent, D.partnerTermsHistory, D.partnerShareAmount, D.realtorShareAmount,
    DEAL_B73.partnerPaidAmount, DEAL_B73.partnerOwedAmount]],
  [DEAL_PAYMENT.object, [P.name, P.deal, P.purpose, P.amount, P.paidAt, P.notes]],
  [OPS_EVENT.object, eventFields],
];
const canWrite = (viewer: ViewerAccess) => writable.every(([object, fields]) =>
  viewer.canUpdate(object) && fields.every((field) => viewer.canUpdateField(object, field)));

const money = '{ amountMicros currencyCode }';
const fields = `id name updatedAt agreedAt stage listingId listing { name } partnerOfficeId partnerOffice { name }
  partnerSharePercent partnerTermsHistory realtorSharePercent soldPrice ${money}
  buyerPercent sellerPercent buyerAgreedAmount ${money} sellerAgreedAmount ${money}`;
const agreement = (row?: Agreement | null) => row ? { id: row.id, sharedAt: row.sharedAt, percent: row.sharePercent } : null;
const conversation = (deal: Deal) => uid(`partner.question.${deal.id}.${deal.partnerOfficeId}.${deal.agreedAt}`);
const payoutId = (deal: Deal) => uid('partner.payout.' + conversation(deal));
const eventType = 'family.partner-settlement';

const project = (deal: Deal, shares: Parameters<typeof partnerTerms>[1], payments: Payment[], messages: Message[], editable: boolean) => {
  const terms = partnerTerms(deal, shares);
  const { history, percent } = terms;
  const entries = payments.map((p) => ({ ...p, amount: amount(p.amount) }));
  const totals = commissionTotals(commissionMoney({
    stage: deal.stage, soldPrice: amount(deal.soldPrice),
    terms: {
      buyer: { percent: deal.buyerPercent, agreed: amount(deal.buyerAgreedAmount) },
      seller: { percent: deal.sellerPercent, agreed: amount(deal.sellerAgreedAmount) },
    },
  }, entries));
  const compute = (rate: number | null) => partnerMoney(totals.expected, true, rate, deal.realtorSharePercent, entries);
  const result = compute(percent);
  const payouts = payments.filter((p) => p.purpose === 'PARTNER_PAYOUT')
    .map((p) => ({ id: p.id, paidAt: p.paidAt, amount: egpAmount(p.amount) }));
  const thread = messages.filter((m) => m.eventType === eventType && m.payload?.simulated === true &&
    m.payload.conversationId === conversation(deal));
  const drafted = thread.some((m) => m.id === conversation(deal) && m.payload?.source === 'office');
  const replies = thread.flatMap((m) => m.payload?.source === 'dad' && typeof m.payload.text === 'string'
    ? [{ id: m.id, at: m.occurredAt, text: m.payload.text }] : []).sort((a, b) => a.at.localeCompare(b.at));
  const { candidate, conflict } = settlementEvidence(replies, deal.agreedAt, new Date().toISOString());
  const alreadyPaid = payouts.some((p) => p.id === payoutId(deal) ||
    (p.amount === candidate?.amount && p.paidAt.slice(0, 10) === candidate.paidAt.slice(0, 10)));
  const row: PartnerRow = {
    dealId: deal.id, name: deal.name || deal.id, agreedAt: deal.agreedAt, updatedAt: deal.updatedAt,
    listingName: deal.listing?.name || '', officeName: deal.partnerOffice?.name || '',
    prospective: agreement(terms.prospective), eligible: agreement(terms.eligible), copied: agreement(history?.copied),
    overrides: history?.overrides.map(({ at, percent: to, reason }, index, all) =>
      ({ from: all[index - 1]?.percent ?? history.original, to, at, reason })) ?? [],
    percent, expected: totals.expected, received: totals.collected, internal: result.realtorShare,
    share: result.partnerShare, paid: payouts.some((p) => p.amount === null) ? null : result.partnerPaid ?? 0,
    owed: result.partnerOwed, payouts, drafted, replies, conflict,
    candidate: drafted && !alreadyPaid && candidate && candidate.amount <= (result.partnerOwed ?? 0) ? candidate : null,
    canEdit: editable && !!history && deal.stage !== 'FELL_THROUGH',
  };
  return { deal, terms, row, compute, result };
};

const load = async (api: Api, editable: boolean) => {
  const deals = (await api.readAll<Deal>('deals', fields)).filter((deal) => deal.partnerOfficeId);
  const ids = deals.map((deal) => deal.id);
  const [shares, payments, messages] = await Promise.all([
    api.readWhereIn<Parameters<typeof partnerTerms>[1][number]>('listingShares', 'id listingId officeId sharedAt sharePercent',
      'listingId', [...new Set(deals.flatMap((d) => d.listingId ? [d.listingId] : []))]),
    api.readWhereIn<Payment>('dealPayments', `id dealId paidAt purpose amount ${money}`, 'dealId', ids),
    api.readWhereIn<Message>('opsEvents', 'id subjectId occurredAt eventType payload', 'subjectId', ids, `eventType: { eq: "${eventType}" }`),
  ]);
  return deals.map((deal) => project(deal, shares, payments.filter((p) => p.dealId === deal.id),
    messages.filter((m) => m.subjectId === deal.id), editable));
};

const save = async (api: Api, view: ReturnType<typeof project>, request: Change) => {
  const { deal, row, terms, compute } = view;
  if (!row.canEdit || !terms.history || deal.updatedAt !== request.updatedAt) return false;
  const at = new Date().toISOString();
  const conversationId = conversation(deal);
  if (request.action === 'draft' || request.action === 'reply') {
    const draft = request.action === 'draft';
    if (!draft && !row.drafted) return false;
    const text = draft ? `بابا، دفعنا كام للشريك وإمتى؟ ${row.name} · ${deal.id} · ${deal.agreedAt}` : request.text.trim();
    const id = draft ? conversationId : uid(conversationId + '.' + text);
    const payload = { simulated: true, conversationId, source: draft ? 'office' : 'dad', text, messageId: id, kind: 'text' };
    await createOnce(api, 'OpsEvent', 'OpsEvents', [{
      id, name: 'تجربة خاصة لتسوية الشريك', eventType, module: 'family', version: 1,
      subjectObject: 'deal', subjectId: deal.id, occurredAt: at, payload,
    }]);
    return true;
  }

  let history = terms.history;
  let percent = terms.percent;
  let balances = view.result;
  if (request.action === 'override') {
    if (request.percent === percent) return false;
    const change = { id: uid(deal.id + '.' + deal.updatedAt), at, percent: request.percent, reason: request.reason.trim() };
    const next = overridePartner(history, change);
    if (!next) return false;
    history = next;
    percent = request.percent;
    balances = compute(percent);
  } else {
    const evidence = row.candidate;
    if (!evidence || evidence.replyId !== request.replyId) return false;
    const id = payoutId(deal);
    const payment = {
      id, dealId: deal.id, purpose: 'PARTNER_PAYOUT', paidAt: evidence.paidAt, amount: egpMoney(evidence.amount),
      name: 'دفعنا للشريك ← ' + row.name, notes: 'إثبات تجريبي · ' + evidence.replyId,
    };
    await createOnce(api, 'DealPayment', 'DealPayments', [payment]);
    const [stored] = await api.readWhereIn<Payment>('dealPayments', `id dealId purpose amount ${money} paidAt`, 'id', [id]);
    if (!stored || stored.dealId !== deal.id || stored.purpose !== payment.purpose ||
      egpAmount(stored.amount) !== evidence.amount || Date.parse(stored.paidAt) !== Date.parse(evidence.paidAt)) return false;
    const paid = (row.paid ?? 0) + evidence.amount;
    balances = { ...balances, partnerPaid: paid, partnerOwed: (row.owed ?? 0) - evidence.amount };
  }
  const value = {
    partnerTermsHistory: JSON.stringify(history), partnerSharePercent: percent,
    partnerShareAmount: egpMoney(balances.partnerShare), partnerPaidAmount: egpMoney(balances.partnerPaid),
    partnerOwedAmount: egpMoney(balances.partnerOwed), realtorShareAmount: egpMoney(balances.realtorShare),
  };
  return await api.updateByValue('Deal', 'Deals', [{ id: deal.id, value }], (patch) => patch, guardOn(deal.updatedAt)) === 1;
};

const valid = (request: Change) => {
  if (!validate(request.dealId) || typeof request.updatedAt !== 'string') return false;
  switch (request.action) {
    case 'draft': return true;
    case 'confirm': return validate(request.replyId);
    case 'reply': return typeof request.text === 'string' && !!request.text.trim() && request.text.length <= 200;
    case 'override': return Number.isFinite(request.percent) && request.percent >= 0 && request.percent <= 100 &&
      Number(request.percent.toFixed(1)) === request.percent && typeof request.reason === 'string' &&
      !!request.reason.trim() && request.reason.length <= 200;
    default: return false;
  }
};

const handler = async ({ body }: RoutePayload<PartnerRequest>): Promise<PartnerResponse> => {
  const api = createApi();
  const viewer = await readViewerAccess(api);
  const editable = canWrite(viewer);
  if (!readable.every(([object, ids]) => viewer.canRead(object) && ids.every((id) => viewer.canReadField(object, id))) ||
    (body?.action !== 'read' && !editable)) return { rows: null, error: 'forbidden' };
  if (!body || (body.action !== 'read' && !valid(body))) return { rows: null, error: 'invalid' };
  let views = await load(api, editable);
  if (body.action !== 'read') {
    const current = views.find(({ deal }) => deal.id === body.dealId);
    if (!current || !await save(api, current, body)) return { rows: null, error: 'conflict' };
    views = await load(api, editable);
  }
  return { rows: views.map(({ row }) => row) };
};

export default defineLogicFunction({
  universalIdentifier: uid('logicFunction.partnerBalance'),
  name: 'partner-balance',
  description: 'Trace partner terms and confirm outgoing settlements from private simulated evidence',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/partner-balance', httpMethod: 'POST', isAuthRequired: true },
});
