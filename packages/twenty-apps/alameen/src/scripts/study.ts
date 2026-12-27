import { randomUUID } from 'node:crypto';
import { validate } from 'uuid';

import { CALL, DEAL, DEAL_PAYMENT, DEAL_VARIABLE, uid, VIEWING } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { confirmedPayoutIds } from 'src/jobs/commission';
import { type ViewerAccess } from 'src/roles/viewer';
import { permitted, readDrafts, replaceDraft } from 'src/scripts/approved';
import { type Call, compare, type Deal, type Receipt, type StudyAction, type StudyReply, validEnrollment, type Visit } from 'src/scripts/comparison';
import { validDetails, validKey } from 'src/scripts/draft';
import { readEvidence, type ScriptLink, scriptLinkId } from 'src/scripts/exposure';

const canCompare = (viewer: ViewerAccess) => {
  const read = (object: string, ...fields: string[]) =>
    viewer.canRead(object) && fields.every((field) => viewer.canReadField(object, field));
  const link = DEAL_VARIABLE.field;
  const payment = DEAL_PAYMENT.field;
  return permitted(viewer)
    && read(CALL.object, CALL.field.person, CALL.field.channel, CALL.field.outcome, CALL.field.calledAt, uid('call.scriptEvidence'))
    && read(VIEWING.object, VIEWING.field.buyer, VIEWING.field.startsAt, VIEWING.field.status, '45bdf1d1-c969-573b-96db-4e71873444ed')
    && read(DEAL.object, DEAL.field.buyer, DEAL.field.stage, DEAL.field.dealType, DEAL.field.agreedAt)
    && read(DEAL_VARIABLE.object, link.name, link.variable, link.deal, link.shown)
    && read(DEAL_PAYMENT.object, payment.purpose, payment.amount, payment.paidAt, payment.deal);
};

export const study = async (api: ReturnType<typeof createApi>, viewer: ViewerAccess, command: StudyAction): Promise<StudyReply> => {
  const { key, revision, versionId, enrollment } = command;
  if (!canCompare(viewer) || !validKey(key) || !validate(versionId)) return { ok: false };
  const draft = (await readDrafts(api)).find((row) => row.key === key && row.revision === revision);
  if (!draft || (draft.study !== undefined && !Array.isArray(draft.study))) return { ok: false };
  const approval = [draft.approved, ...draft.history].find((item) => item?.versionId === versionId);
  if (!approval || !validDetails(approval.fields) || !Number.isFinite(Date.parse(approval.approvedAt))) return { ok: false };
  const calls = await api.readAll<Call>('calls', 'id personId channel outcome calledAt scriptEvidence', '{ scriptEvidence: { is: NOT_NULL } }');
  const linked = calls.flatMap((call) => {
    const evidence = readEvidence(call.scriptEvidence, call.id);
    return evidence?.versionId === versionId && evidence.variableId === draft.variableId ? [evidence] : [];
  });
  const buyers = [...new Set(linked.map((row) => row.buyerId))];
  const dealIds = [...new Set(linked.map((row) => row.dealId).filter(Boolean))];
  const linkIds = linked.filter((row) => row.dealId).map((row) => scriptLinkId(row.assignmentId));
  const history = viewer.canReadField(DEAL.object, DEAL.field.partnerTermsHistory) ? ' partnerTermsHistory' : '';
  const [visits, records, links, payments] = await Promise.all([
    api.readWhereIn<Visit>('viewings', 'id buyerId status startsAt createdAt', 'buyerId', buyers),
    api.readAll<Deal & { partnerTermsHistory?: string | null }>('deals', 'id buyerId stage dealType agreedAt' + history),
    api.readWhereIn<ScriptLink>('dealVariables', 'id name variableId dealId shown', 'id', linkIds),
    api.readWhereIn<Receipt>('dealPayments', 'id dealId purpose paidAt amount { amountMicros currencyCode }', 'dealId', dealIds),
  ]);
  const payouts = confirmedPayoutIds(records);
  const deals = records.filter((deal) => dealIds.includes(deal.id));
  const sources = { calls, visits, deals, links, payments: payments.filter((p) => !payouts.has(p.id)) };
  const now = Date.now();
  const report = compare(draft, approval, sources, now);
  if (enrollment === undefined) return { ok: true, study: report, revision };
  if (!validEnrollment(enrollment) || enrollment.versionId !== versionId) return { ok: false };
  const pending = report.pending.find((row) => row.callId === enrollment.callId);
  const prior = pending?.enrollment;
  if (prior && (prior.arm !== enrollment.arm || prior.qualified !== enrollment.qualified || !enrollment.offered
    || (!enrollment.declined && !enrollment.viewingId))) return { ok: false };
  const call = pending ?? report.calls.find((row) => row.callId === enrollment.callId);
  if (!call || call.buyerId !== enrollment.buyerId || call.calledAt !== enrollment.calledAt
    || (!call.exposed && (enrollment.offered || enrollment.qualified))
    || (enrollment.viewingId && call.visits.filter((row) => row.id === enrollment.viewingId).length !== 1)) return { ok: false };
  const rows = draft.study ?? [];
  const next = {
    ...draft, revision: randomUUID(),
    study: prior ? rows.map((row) => row === prior ? enrollment : row) : [...rows, enrollment],
  };
  const updated = compare(next, approval, sources, now);
  if (!updated.records.some((row) => row.callId === enrollment.callId) || !await replaceDraft(api, draft, next)) return { ok: false };
  return { ok: true, study: updated, revision: next.revision };
};
