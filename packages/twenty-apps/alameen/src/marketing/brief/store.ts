import { validate as isUuid } from 'uuid';

import { type Api } from 'src/command-center/contract';
import { LISTING, LISTING_QUESTION, MARKETING_CAMPAIGN, PROPERTY, uid } from 'src/ids';
import { guardOn, type Money } from 'src/jobs/api';
import { staleBefore } from 'src/jobs/freshness';
import { blankDraft, type BriefReply, type BriefRequest, type Draft, type Evidence, validDraft } from 'src/marketing/brief/draft';
import { CAMPAIGN_UPDATED_AT } from 'src/marketing/campaigns';
import { mayRead, type ViewerAccess } from 'src/roles/viewer';
import { approved, type Topic, topicOf } from 'src/vivia/answer';

type Campaign = { listingId: string; shootBrief: string | null; briefRevision: number; updatedAt: string };
type Listing = {
  property: { id: string; deletedAt: string | null } | null;
  id: string; propertyId: string | null; status: string; lastConfirmedAt: string; askingPrice: Money; installmentYears: number | null;
};
type Question = Parameters<typeof approved>[0];
const { object, field } = MARKETING_CAMPAIGN;
const L = LISTING.field;
const Q = LISTING_QUESTION.field;
const permission = (viewer: ViewerAccess) =>
  mayRead(viewer, [object, LISTING.object, LISTING_QUESTION.object, PROPERTY.object], [
    ...[field.listing, field.shootBrief, field.briefRevision, CAMPAIGN_UPDATED_AT].map((field) => ({ object, field })),
    ...[L.status, L.property, L.askingPrice, L.lastConfirmedAt, L.installmentYears].map((field) => ({ object: LISTING.object, field })),
    ...[Q.listing, Q.question, Q.answer, Q.answerApproval].map((field) => ({ object: LISTING_QUESTION.object, field })),
  ]) && viewer.canUpdateField(object, field.shootBrief) && viewer.canUpdateField(object, field.briefRevision);

const evidenceFor = (listing: Listing, questions: Question[], now: Date): Evidence => {
  const date = new Date(listing.lastConfirmedAt);
  const propertyId = listing.property?.deletedAt === null && listing.property.id === listing.propertyId ? listing.propertyId : null;
  const confirmedAt = propertyId && date > staleBefore(now) && date <= now ? listing.lastConfirmedAt : null;
  const micros = Number(listing.askingPrice?.amountMicros);
  const price = confirmedAt && listing.askingPrice?.currencyCode === 'EGP' && Number.isSafeInteger(micros) &&
    micros > 0 && micros % 1e6 === 0 ? (micros / 1e6).toLocaleString('ar-EG') + ' جنيه' : null;
  const terms: Question[] = [];
  const asked = new Set<Topic>();
  for (const question of questions) {
    const topic = typeof question.question === 'string' && topicOf(question.question);
    if (topic === 'terms') terms.push(question);
    if (topic) asked.add(topic);
  }
  const answer = terms.length === 1 && approved(terms[0], listing, propertyId, now);
  return {
    price, confirmedAt, asked: [...asked].sort(),
    terms: answer ? { id: terms[0].id, answer: answer.answer } : null,
  };
};

export const shootBrief = async (
  api: Api, viewer: ViewerAccess, request: BriefRequest | null, now = new Date(),
): Promise<BriefReply> => {
  if (!permission(viewer)) return { ok: false, reason: 'forbidden' };
  if (!request || !isUuid(request.campaignId) || !isUuid(request.listingId) ||
    (request.action !== 'read' && (request.action !== 'save' || !Number.isSafeInteger(request.revision) || !validDraft(request.draft)))) {
    return { ok: false, reason: 'invalid' };
  }
  const { campaignId, listingId } = request;
  try {
    const [row] = await api.readAll<Campaign>('marketingCampaigns', 'listingId shootBrief briefRevision updatedAt',
      `{ id: { eq: "${campaignId}" } }`);
    if (!row || row.listingId !== listingId) return { ok: false, reason: 'unavailable' };
    const [listing] = await api.readAll<Listing>('listings',
      'id propertyId property { id deletedAt } status lastConfirmedAt askingPrice { amountMicros currencyCode } installmentYears',
      `{ id: { eq: "${listingId}" } }`);
    if (listing?.status !== 'AVAILABLE') return { ok: false, reason: 'unavailable' };
    const questions = await api.readAll<Question>('listingQuestions', 'id listingId question answer answerApproval',
      `{ listingId: { eq: "${listingId}" } }`);
    const evidence = evidenceFor(listing, questions, now);
    const evidenceKey = (data: string | null) => uid(JSON.stringify([campaignId, listingId, listing.propertyId, evidence, data || null]));
    const revision = row.briefRevision;
    const saved = row.shootBrief ? JSON.parse(row.shootBrief) : null;
    if (row.shootBrief && (saved?.listingId !== listingId || !validDraft(saved.draft))) return { ok: false, reason: 'invalid' };
    if (request.action === 'read') {
      const draft: Draft = saved?.draft ?? blankDraft();
      if (saved && saved.topics !== evidence.asked.join(',')) draft.shots[2] = false;
      return { ok: true, draft, evidence, evidenceKey: evidenceKey(row.shootBrief), revision };
    }
    if (request.revision !== revision || request.evidenceKey !== evidenceKey(row.shootBrief)) return { ok: false, reason: 'conflict' };
    const draft = request.draft;
    const value = { shootBrief: JSON.stringify({ listingId, draft, topics: evidence.asked.join(',') }), briefRevision: revision + 1 };
    const guard = `listingId: { eq: "${listingId}" } briefRevision: { eq: ${revision} } ${guardOn(row.updatedAt)}`;
    const count = await api.updateByValue('MarketingCampaign', 'MarketingCampaigns',
      [{ id: campaignId, value }], (data) => data, guard);
    return count === 1 ? { ok: true, draft, evidence, evidenceKey: evidenceKey(value.shootBrief), revision: revision + 1 } : { ok: false, reason: 'conflict' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
};
