import { validate as isUuid } from 'uuid';

import { switchesCovering } from 'src/command-center/jobs';
import { vivia } from 'src/command-center/modules/vivia.module';
import { type Evidence, type Listing, pageAnswer } from 'src/connections/page-answer';
import { LISTING, LISTING_B9, uid, VIEWING } from 'src/ids';
import { type createApi, createOnce, guardOn } from 'src/jobs/api';
import { STANDARD } from 'src/make-it-ours/state';
import { type Enquiry, followViewing, receiveComment, transfer } from 'src/marketing/enquiry';
import type { InboxReply, InboxRequest, Thread } from 'src/marketing/inbox-contract';
import { inboxSeal } from 'src/marketing/release-delivery';
import { releases } from 'src/marketing/releases';
import { type ViewerAccess } from 'src/roles/viewer';
import { offSwitch } from 'src/running/track';
import { prompts } from 'src/vivia/answer';
import { recordPageQuestion } from 'src/vivia/question-review';
import { canReadQuestionBuyers, canReviewQuestions } from 'src/vivia/question-visibility';

type Api = ReturnType<typeof createApi>;
type Conversation = Enquiry & { owner?: string };
type Card = {
  updatedAt: string;
  listingId: string;
  releaseRevision: number;
  releasePlan: { inbox?: { threads: Conversation[]; seal: string } };
};
type Person = { id: string; name: { firstName: string; lastName: string } };
type Visit = { id: string; buyerId: string; listingId: string; propertyId: string; status: string };
const visitFields = 'id buyerId listingId propertyId status';
const conflict = { ok: false, reason: 'conflict' } as const;
const forbidden = { ok: false, reason: 'forbidden' } as const;
const invalid = { ok: false, reason: 'invalid' } as const;
const unresolved = { ok: false, reason: 'unresolved' } as const;
const identifier = (id: string) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);

const allowed = (viewer: ViewerAccess) => canReviewQuestions(viewer) && canReadQuestionBuyers(viewer) &&
  viewer.canReadField(STANDARD.person.object, STANDARD.person.fields.name) &&
  viewer.canUpdateField(STANDARD.person.object, STANDARD.person.fields.name) &&
  [LISTING.field.name, LISTING.field.lastConfirmedAt, LISTING_B9.limitedReplies].every((field) => viewer.canReadField(LISTING.object, field)) &&
  [VIEWING.field.name, VIEWING.field.buyer, VIEWING.field.listing, VIEWING.field.property, VIEWING.field.startsAt,
    VIEWING.field.status].every((field) => viewer.canUpdateField(VIEWING.object, field));

const run = async (api: Api, viewer: ViewerAccess, actor: string, request: InboxRequest): Promise<InboxReply> => {
  const { campaignId, version, action } = request;
  if (!['list', 'receive', 'transfer', 'claim', 'book', 'held', 'no-show'].includes(action)) return invalid;
  if (!isUuid(campaignId) || typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version)) return invalid;
  const conversationId = action === 'receive' ? request.conversation?.id : action === 'list' ? '' : request.conversationId;
  if (action !== 'list' && !identifier(conversationId)) return invalid;
  if (action === 'receive' && (request.simulated !== true || request.event !== 'message_created' || !identifier(request.id) ||
      typeof request.content !== 'string' || !request.content.trim() || request.content.length > 1000 || request.content.includes('\0'))) return invalid;

  const reply = await releases(api, viewer, { action: 'list', campaignId });
  if (!reply.ok) return reply.reason === 'forbidden' ? forbidden : unresolved;
  const [calendar] = reply.calendars;
  const entry = calendar?.entries.find((row) => row.version === version);
  const receipt = entry?.receipt;
  if (!receipt || entry.status !== 'CONFIRMED' || receipt.publisher !== 'postiz-test' || receipt.channel !== 'FACEBOOK_PAGE' ||
      receipt.campaignId !== campaignId || receipt.version !== version || receipt.account !== entry.account ||
      (action === 'receive' && (request.account !== receipt.account || request.post !== receipt.id))) return unresolved;

  const [card] = await api.readWhereIn<Card>('marketingCampaigns', 'updatedAt listingId releaseRevision releasePlan', 'id', [campaignId]);
  if (!card || card.releaseRevision !== calendar.revision || card.listingId !== receipt.listingId) return conflict;
  const saved = card.releasePlan.inbox;
  if (saved && (!saved.seal || saved.seal !== inboxSeal(campaignId, saved.threads))) return conflict;
  const all = saved?.threads ?? [];
  const current = () => all.filter((row) => row.receipt.version === version);
  if (current().some((row) => row.receipt.id !== receipt.id || row.receipt.listingId !== receipt.listingId)) return conflict;
  const prior = current().find((row) => row.conversationId === conversationId);
  const readOffer = () => api.readWhereIn<Listing & { name: string }>('listings',
    'id name propertyId status updatedAt lastConfirmedAt property { id deletedAt } limitedReplies installmentYears askingPrice { amountMicros currencyCode }',
    'id', [receipt.listingId]);
  const [listing] = await readOffer();
  if (!listing || !listing.propertyId || listing.id !== receipt.listingId) return unresolved;
  const readEvidence = () => api.readWhereIn<Evidence>('listingQuestions', 'id listingId question answer answerApproval',
    'listingId', [listing.id], 'answerApproval: { is: NOT_NULL }');
  const evidence = await readEvidence();
  const repliesAllowed = !!entry.url && calendar.available && !await offSwitch(api, switchesCovering(vivia, 'listingReadiness'));
  const now = new Date();
  let next: Conversation | undefined;
  if (action === 'receive') {
    const buyerId = uid(JSON.stringify(['marketing-buyer', campaignId, version, conversationId]));
    const received = receiveComment(prior ?? null, {
      account: request.account, post: request.post, messageId: request.id, conversationId, words: request.content,
    }, { calendars: reply.calendars, buyerId, listing, evidence, now, repliesAllowed });
    if (received.status === 'UNRESOLVED') return unresolved;
    if (received !== prior) {
      if (!prior) {
        const buyer = { id: buyerId, name: { firstName: 'مشتري تجريبي', lastName: buyerId.slice(0, 8) } };
        await createOnce(api, 'Person', 'People', [buyer]);
      }
      const turn = received.turns[received.turns.length - 1];
      if (turn.privateQuestion && !await recordPageQuestion(api, viewer, actor, listing.id, {
        channel: 'page-test', personId: buyerId, conversationId, messageId: request.id,
      }, turn.privateQuestion === 'terms' ? prompts.terms : turn.words)) return conflict;
      next = received;
    }
  } else if (action !== 'list') {
    if (!prior) return unresolved;
    if (prior.owner && prior.owner !== actor) return forbidden;
    if (action === 'transfer') {
      if (prior.status === 'ANSWERED' || prior.status === 'UNANSWERED') next = transfer(prior);
    } else if (action === 'claim') {
      if (prior.status !== 'TRANSFERRED') return conflict;
      if (!prior.owner) next = { ...prior, owner: actor };
    } else if (!prior.owner) return conflict;
    else if (action === 'book') {
      if (prior.status === 'TRANSFERRED') {
        if (!calendar.available || listing.status !== 'AVAILABLE') return conflict;
        const id = uid('marketing-viewing.' + prior.buyerId);
        const booking = { id, buyerId: prior.buyerId, listingId: listing.id, propertyId: listing.propertyId, status: 'BOOKED' };
        const visit = { ...booking, name: 'معاينة تجريبية · ' + listing.name, startsAt: now.toISOString() };
        await createOnce(api, 'Viewing', 'Viewings', [visit]);
        next = { ...followViewing(prior, booking), owner: actor };
      }
    } else if (action === 'held' || action === 'no-show') {
      if (prior.status !== 'BOOKED') return conflict;
      const guard = `buyerId: { eq: "${prior.buyerId}" } listingId: { eq: "${listing.id}" } propertyId: { eq: "${listing.propertyId}" } status: { in: [BOOKED, CONFIRMED] }`;
      const status = action === 'held' ? 'DONE' : 'NO_SHOW';
      const count = await api.updateByValue('Viewing', 'Viewings', [{ id: prior.viewingId, value: status }], (value) => ({ status: value }), guard);
      if (!count) {
        const [visit] = await api.readWhereIn<Visit>('viewings', visitFields, 'id', [prior.viewingId]);
        if (visit?.status !== status || visit.listingId !== listing.id || visit.buyerId !== prior.buyerId || visit.propertyId !== listing.propertyId) return conflict;
      }
    } else return invalid;
  }

  if (next) {
    if (prior) all[all.indexOf(prior)] = next;
    else all.push(next);
  }
  const rows = current();
  const people = await api.readWhereIn<Person>('people', 'id name { firstName lastName }', 'id', rows.map((row) => row.buyerId));
  const visits = await api.readWhereIn<Visit>('viewings', visitFields, 'id', rows.flatMap((row) => 'viewingId' in row ? [row.viewingId] : []));
  const threads: Thread[] = [];
  for (const row of rows) {
    const buyer = people.find((person) => person.id === row.buyerId);
    if (!buyer) return unresolved;
    let status: Thread['status'] = row.status;
    const viewingId = 'viewingId' in row ? row.viewingId : undefined;
    if (viewingId) {
      const visit = visits.find((item) => item.id === viewingId);
      if (!visit || visit.propertyId !== listing.propertyId || visit.listingId !== listing.id || visit.buyerId !== row.buyerId ||
          !['BOOKED', 'CONFIRMED', 'DONE', 'NO_SHOW'].includes(visit.status)) status = 'UNRESOLVED';
      else status = followViewing(row, visit).status;
    }
    if (action === 'book' && row === next && status !== 'BOOKED') return conflict;
    const turns = row.turns.map((turn) => {
      if (turn.privateQuestion) return { ...turn, privateQuestion: turn.words };
      if (!turn.reply || (repliesAllowed && pageAnswer(turn.words, listing, entry.copy, evidence, now, []).text === turn.reply)) return turn;
      return { messageId: turn.messageId, words: turn.words };
    });
    if (status === 'ANSWERED' && turns.some((turn) => !turn.reply)) status = 'UNANSWERED';
    threads.push({ conversationId: row.conversationId, buyerId: buyer.id, buyer: [buyer.name.firstName, buyer.name.lastName].join(' ').trim(),
      listingId: listing.id, listing: listing.name, claimed: !!row.owner, mine: row.owner === actor, status, turns, viewingId });
  }
  // Buyer creation and question review can race a pause, withdrawal or relink.
  // Revalidate before recording a simulated reply or exposing one on a reload.
  if (threads.some(thread => thread.turns.some(turn => turn.reply))) {
    const [[live], approvals, paused] = await Promise.all([
      readOffer(), readEvidence(), offSwitch(api, switchesCovering(vivia, 'listingReadiness')),
    ]);
    if (!live || live.id !== listing.id || live.updatedAt !== listing.updatedAt ||
        live.limitedReplies !== listing.limitedReplies || live.propertyId !== listing.propertyId ||
        live.property?.id !== listing.propertyId || live.property.deletedAt !== null || live.status !== 'AVAILABLE' || paused) return conflict;
    // Approval can expire or be withdrawn without changing the listing revision.
    const checkedAt = new Date();
    for (const thread of threads) {
      for (const turn of thread.turns) {
        if (turn.reply && pageAnswer(turn.words, live, entry.copy, approvals, checkedAt, []).text !== turn.reply) return conflict;
      }
    }
  }
  if (next) {
    const seal = inboxSeal(campaignId, all);
    if (!seal) return conflict;
    const value = { releasePlan: { ...card.releasePlan, inbox: { threads: all, seal } }, releaseRevision: calendar.revision + 1 };
    const guard = `listingId: { eq: "${listing.id}" } releaseRevision: { eq: ${calendar.revision} } ${guardOn(card.updatedAt)}`;
    if (!await api.updateByValue('MarketingCampaign', 'MarketingCampaigns', [{ id: campaignId, value }], (data) => data, guard)) return conflict;
  }
  const held = new Set(threads.filter((thread) => thread.status === 'HELD').map((thread) => thread.viewingId));
  return { ok: true, threads, held: held.size, revision: calendar.revision + (next ? 1 : 0), ...(next && { updatedFrom: calendar.revision }) };
};

export const inbox = async (api: Api, viewer: ViewerAccess, actor: string | null, request?: InboxRequest | null): Promise<InboxReply> => {
  if (!actor || !allowed(viewer) || process.env.RELEASE_TEST_SINK !== 'recovery') return forbidden;
  if (!request) return invalid;
  try {
    return await run(api, viewer, actor, request);
  } catch {
    return { ok: false, reason: 'failed' };
  }
};
