import { randomUUID } from 'node:crypto';

import { LISTING, LISTING_QUESTION as Q, PROPERTY, uid } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { STANDARD } from 'src/make-it-ours/state';
import { type ViewerAccess } from 'src/roles/viewer';
import { canReadQuestionBuyers, canReviewQuestions, completedVisit } from 'src/vivia/question-visibility';
import { appliesToProperty, type Board, type Command, type Approval, approvalWindow, approved, answers, prompts, type Topic, topicOf } from 'src/vivia/answer';
import { sameUpdate, textRevision } from 'src/vivia/update-guards';
import { type InboundPolicy, limitedReplyFacts } from 'src/vivia/limited-replies';

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'gql' | 'updateByValue' | 'createMany'>;
type Name = { firstName: string; lastName: string };
export type Reviewer = Name & { workspaceMember: { userWorkspaceId: string | null; name: Name } | null };

// Invited users can have a name only on the membership in the current workspace.
export const reviewerName = (user: Reviewer, actor: string | null) => {
  const member = user.workspaceMember;
  const fullName = (name: Name) => [name.firstName, name.lastName].join(' ').trim();
  return (actor && member?.userWorkspaceId === actor && fullName(member.name)) || fullName(user);
};

type Buyer = { id: string; listingId: string; propertyId: string; buyerId: string; name: string; status: string };
type Listing = { property?: { propertyType: string } | null; buyers: Buyer[]; id: string; propertyId: string; limitedReplies: string; ownerId?: string; sourcedById?: string;
  status: string; lastConfirmedAt: string; installmentYears: number | null };
type Question = { id: string; listingId: string; question: string; answer: string; askedById?: string;
  updatedAt: string; reviewState: string; answerApproval: string };
type Inbound = { channel: string; conversationId: string; personId: string; messageId: string; policy: () => Promise<InboundPolicy> };
type PageSource = Omit<Inbound, 'policy'> & { channel: 'page-test' };
type Waiter = { token: string; viewingId?: string; evidence?: string; conversation: string; label: string; person?: string; sources: string[]; ownerName?: string; words: string[]; owner?: string; acceptedAt?: string; resolvedAt?: string; resolution?: string };
type Review = { revision: string; waiters: Waiter[]; evidence?: string; reviewer?: string; at?: string;
  status?: 'approved' | 'withdrawn' | 'conflict' | 'expired' };
const state = (q: Question): Review => q.reviewState ? JSON.parse(q.reviewState) : { revision: '', waiters: [] };
const version = (q: Question) => q.updatedAt + '/' + state(q).revision;
const prepared = (id: string) => /^a1a00000-0000-4000-8000-00001200000[12]$/.test(id);
const unavailable = { error: 'مفيش رد متاح. راجع الإذن والتأكيد وربط العقار وتشغيل فيفيا.' } as const;
const changed = { error: 'البيانات اتغيرت. حدّث الأسئلة وراجع الإجابة.' } as const;
const invalid = { error: 'راجع السؤال والمصدر وحاول تاني.' } as const;

const fact = (topic: Topic, facts: NonNullable<Awaited<ReturnType<typeof limitedReplyFacts>>>) => {
  if (topic === 'floor') return facts.floor == null ? null : facts.floor === 0 ? (facts.propertyType === 'SHOP' ? 'المحل أرضي.' : 'الشقة أرضي.') : `الدور ${facts.floor}.`;
  if (topic === 'rooms') return facts.rooms == null ? null : `عدد الأوض ${facts.rooms}.`;
  if (topic === 'size') return facts.sizeM2 == null ? null : `المساحة ${facts.sizeM2} متر مربع.`;
  const matches = facts.questions.filter((q) => q.question === prompts[topic]);
  return matches.length === 1 && typeof matches[0].answer === 'string' ? matches[0].answer : null;
};

const visibleWaiter = (listing: Listing, waiter: Waiter) => !waiter.viewingId ||
  listing.buyers.some((v) => v.id === waiter.viewingId && v.buyerId === waiter.person);

const board = (listing: Listing, rows: Question[], actor: string, now: Date, reply = '', pendingId = '', pendingToken = '') => ({
  buyers: listing.buyers.map(({ id, name, buyerId }) => ({ id, name, buyerId })), pendingToken,
  reply, pendingId, propertyId: listing.propertyId,
  to: listing.ownerId ? 'المالك' : listing.sourcedById ? 'مصدر العرض' : 'مسؤول المكتب',
  person: listing.ownerId || listing.sourcedById || null,
  rows: rows.filter((q) => {
    const topic = topicOf(q.question);
    return !topic || appliesToProperty(topic, listing.property?.propertyType);
  }).map((q) => {
    const review = state(q);
    const waiters = review.waiters.filter((w) => visibleWaiter(listing, w));
    const publicAnswer = approved(q, listing, listing.propertyId, now);
    return {
      id: q.id, version: version(q), topic: topicOf(q.question), question: q.question, answer: q.answer,
      origin: q.askedById || waiters.some((w) => w.person) && !prepared(q.id) ? 'سؤال مسجّل لشخص' :
        prepared(q.id) ? 'عينة مجهزة' : waiters.length ? 'محادثة تجريبية' : 'سجل المكتب',
      publicAnswer: publicAnswer?.answer, evidence: review.evidence, at: review.at,
      status: publicAnswer ? 'معتمد للعميل' : review.status === 'withdrawn' ? 'مسحوب' : review.status === 'conflict' ? 'تعارض · مستني مراجعة'
        : review.status === 'expired' || (review.at && Date.parse(review.at) + approvalWindow <= +now) ? 'انتهت الصلاحية'
        : q.answer ? 'إجابة غير موثقة' : 'مستني إجابة',
      waiters: waiters.map(({ conversation, label, viewingId, sources, person, words, owner, ownerName, resolvedAt, resolution }) =>
        ({ conversation, label, viewingId, sources, person, words, owner: owner ? ownerName || (owner === actor ? 'أنا' : 'زميل المكتب') : '', resolvedAt, resolution })),
    };
  }),
});


async function runReview(api: Api, viewer: ViewerAccess, actor: string | null, id: unknown, input: unknown, clock: () => Date, actorName: string, inbound?: Inbound | PageSource, retries = 2): Promise<Board | { error: string }> {
  if (!actor || !canReviewQuestions(viewer)) return { error: 'معندكش صلاحية لمراجعة الأسئلة.' };
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) || !input || typeof input !== 'object') return invalid;
  const cmd = input as Command;
  const retry = (): Promise<Board | { error: string }> => retries && ['ask', 'accept', 'record'].includes(cmd.op)
    ? runReview(api, viewer, actor, id, input, clock, actorName, inbound, retries - 1) : Promise.resolve(changed);
  if (!viewer.canRead(STANDARD.person.object)) return invalid;
  const links = ['owner', 'sourcedBy'] as const;
  const fields = links.filter((key) => viewer.canReadField(LISTING.object, LISTING.field[key])).map((key) => key + 'Id');
  const [listing] = await api.readAll<Listing>('listings', 'id propertyId property { propertyType } limitedReplies status lastConfirmedAt installmentYears ' + fields.join(' '), `{ id: { eq: "${id}" } }`);
  if (!listing || listing.id !== id) return changed;
  const read = async () => (await api.readAll<Question>('listingQuestions', 'id listingId question answer askedById updatedAt answerApproval reviewState',
    `{ listingId: { eq: "${id}" } }`)).filter((q) => q.listingId === id);
  const rows = await read();
  listing.buyers = !inbound && canReadQuestionBuyers(viewer) ? (await api.readAll<Buyer>('viewings', 'id name buyerId propertyId listingId status',
    `{ listingId: { eq: "${id}" }, status: { eq: DONE } }`)).filter((v) => completedVisit(v, listing)) : [];
  const now = clock();
  const manual = cmd.op === 'record';
  const buyer = manual && listing.buyers.find((v) => v.id === cmd.viewingId && v.buyerId === cmd.buyerId);
  if (manual && !buyer) return invalid;
  if (cmd.op === 'read') return board(listing, rows, actor, now);
  if (!inbound && cmd.propertyId !== listing.propertyId) return changed;
  const words = cmd.words;
  const asking = manual || cmd.op === 'ask';
  if (asking && (typeof words !== 'string' || !words.trim() || words.length > 1000)) return invalid;
  const asked = asking && words ? topicOf(words) : undefined;
  const key = asked ?? (typeof words === 'string' ? words : '').trim().replace(/\s+/g, ' ');
  const candidateId = uid(`listing-question.${id}.${key}`);
  const matches = rows.filter((q) => asked ? topicOf(q.question) === asked : q.id === (asking ? candidateId : cmd.id));
  if (matches.length > 1) return { error: 'فيه أسئلة مكررة. راجع التعارض الأول.' };
  const row = matches[0];
  const topic = asked ?? (row && topicOf(row.question));
  if (!asking && !row) return invalid;
  if (topic && (asking || cmd.op === 'accept' || cmd.op === 'approve') && !appliesToProperty(topic, listing.property?.propertyType)) return invalid;
  const review: Review = row ? state(row) : { revision: '', waiters: [] };
  const data: Record<string, unknown> = {};
  let reply = '';
  let pendingId = '';
  let pendingToken = '';
  const questionId = row?.id ?? candidateId;
  if (asking || cmd.op === 'accept' || cmd.op === 'resolve') {
    if (!manual && !inbound && cmd.op !== 'resolve' && !['أ', 'ب', 'ج'].includes(cmd.conversation ?? '')) return invalid;
    const conversation = buyer ? uid(JSON.stringify(['office', id, buyer.buyerId])) : inbound ? uid(JSON.stringify([inbound.channel, inbound.conversationId, inbound.personId]))
      : cmd.op === 'resolve' ? cmd.conversation : uid(JSON.stringify(['demo', id, actor, cmd.conversation]));
    if (!conversation || !viewer.canReadField(PROPERTY.object, PROPERTY.field.rooms)) return invalid;
    const waiter = review.waiters.find((w) => w.conversation === conversation);
    if (waiter && !visibleWaiter(listing, waiter)) return changed;
    if (buyer) {
      if (!words) return invalid;
      if (!waiter) review.waiters.push({ token: randomUUID(), conversation, person: buyer.buyerId, viewingId: buyer.id,
        label: buyer.name, sources: [buyer.id], words: [words], owner: actor, ownerName: actorName, acceptedAt: now.toISOString() });
      else {
        if (!waiter.words.includes(words)) waiter.words.push(words);
        waiter.viewingId = buyer.id;
        waiter.label = buyer.name;
        waiter.sources = [buyer.id];
        if (waiter.resolvedAt) Object.assign(waiter, { resolvedAt: undefined, resolution: undefined, owner: actor, ownerName: actorName, acceptedAt: now.toISOString() });
      }
    } else if (inbound && !('policy' in inbound)) {
      if (!asking || !words) return invalid;
      if (waiter) return board(listing, rows, actor, now);
      review.waiters.push({ token: randomUUID(), conversation, person: inbound.personId, words: [words],
        label: 'تعليق صفحة تجريبي', sources: [inbound.messageId], owner: actor, acceptedAt: now.toISOString() });
    } else if (cmd.op === 'resolve' && (!topic || waiter?.viewingId)) {
      if (!waiter?.owner || waiter.resolvedAt || cmd.version !== version(row) ||
          typeof cmd.resolution !== 'string' || !cmd.resolution.trim() || cmd.resolution.length > 500 ||
          typeof cmd.evidence !== 'string' || cmd.evidence.trim().length < 4 || cmd.evidence.length > 500) return invalid;
      Object.assign(waiter, { token: randomUUID(), resolvedAt: now.toISOString(), resolution: cmd.resolution.trim(), evidence: cmd.evidence.trim() });
    } else {
      const facts = await limitedReplyFacts(api, id, inbound?.policy ?? { viewer, revision: cmd.revision ?? null }, clock);
      if (!facts || (topic && !appliesToProperty(topic, facts.propertyType))) return unavailable;
      const known = topic ? fact(topic, facts) : null;
      if (known && asking) return board(listing, rows, actor, now, known);
      if (asking && words) {
        const source = inbound?.messageId ?? questionId;
        pendingToken = waiter?.token || randomUUID();
        if (!waiter) review.waiters.push({ token: pendingToken, conversation, words: [words], sources: [source],
          label: inbound ? 'محادثة ' + inbound.conversationId : 'تجربة ' + cmd.conversation, person: inbound?.personId });
        else {
          if (!waiter.words.includes(words)) waiter.words.push(words);
          if (!waiter.sources.includes(source)) waiter.sources.push(source);
        }
        pendingId = questionId;
        reply = (topic === 'floor' ? 'الدور لسه مش متأكد عندي.' : 'لسه معنديش إجابة مؤكدة.') + ' تحب أتأكد لك، ولا نتكلم فيه وقت المعاينة؟';
      } else if (!waiter) return invalid;
      else if (cmd.op === 'accept') {
        if (known || !waiter.token || cmd.version !== waiter.token) return changed;
        if (waiter.owner && !waiter.resolvedAt) return board(listing, rows, actor, clock());
        Object.assign(waiter, { owner: actor, ownerName: actorName, acceptedAt: now.toISOString(), resolvedAt: undefined, resolution: undefined });
      } else {
        if (!known || !waiter.owner || waiter.resolvedAt || cmd.version !== version(row)) return { error: 'ثبّت الإجابة الأول، وبعدها اقفل المتابعة.' };
        Object.assign(waiter, { token: randomUUID(), resolvedAt: now.toISOString(), resolution: known });
      }
    }
  } else {
    if (cmd.version !== version(row) || !viewer.canUpdateField(Q.object, Q.field.answerApproval) || !viewer.canUpdateField(Q.object, Q.field.answer)) return changed;
    if (cmd.op === 'approve') {
      const { decision, source, evidence } = cmd;
      if ((topic !== 'gas' && topic !== 'terms') || (source !== 'owner' && source !== 'document') ||
          (source === 'owner' && !listing.ownerId) || (decision !== 'yes' && decision !== 'no') ||
          typeof evidence !== 'string' || evidence.trim().length < 4 || evidence.length > 500) return invalid;
      const proof: Approval = { id: row.id, listingId: id, propertyId: listing.propertyId, topic, decision, source, from: +now, until: +now + approvalWindow };
      data.answer = answers[topic][decision];
      data.answerApproval = JSON.stringify(proof);
      if (!approved({ ...row, ...data }, listing, listing.propertyId, now)) return { error: 'راجع التأكيد وشروط العرض. الإجابة متعارضة أو العرض مش متاح.' };
      review.evidence = (source === 'owner' ? 'المالك' : 'مستند') + ' · ' + evidence.trim();
      review.status = 'approved';
    } else if (cmd.op === 'conflict' || cmd.op === 'withdraw' || cmd.op === 'expire') {
      review.status = cmd.op === 'withdraw' ? 'withdrawn' : cmd.op === 'expire' ? 'expired' : 'conflict';
      data.answerApproval = null;
    } else return invalid;
    review.reviewer = actor;
    review.at = now.toISOString();
  }
  review.revision = randomUUID();
  data.reviewState = JSON.stringify(review);
  if (!row) {
    if (!viewer.canUpdateField(Q.object, Q.field.question) || !viewer.canUpdateField(Q.object, Q.field.listing)) return invalid;
    try {
      await api.createMany('ListingQuestion', 'ListingQuestions', [{ id: questionId, listingId: id, name: topic ? prompts[topic] : 'سؤال للمراجعة', question: words, askedAt: now.toISOString(), ...data }]);
    } catch {
      if (!(await read()).some((q) => q.id === questionId)) throw new Error('Question could not be saved');
      return retry();
    }
  } else {
    const guard = `listingId: { eq: "${id}" } ${sameUpdate(row.updatedAt)} ${textRevision('reviewState', row.reviewState)}`;
    if (await api.updateByValue('ListingQuestion', 'ListingQuestions', [{ id: row.id, value: data }], (value) => value, guard) !== 1) return retry();
  }
  const latest = await read();
  // An office follow-up may have been saved while an operator paused the offer.
  // Keep that history but never hand a stale reply to the channel.
  if (reply && inbound && 'policy' in inbound && !await limitedReplyFacts(api, id, inbound.policy, clock)) return unavailable;
  return board(listing, latest, actor, clock(), reply, pendingId, pendingToken);
}

export const questionReview = (api: Api, viewer: ViewerAccess, actor: string | null, id: unknown, input: unknown, clock: () => Date, actorName: string) =>
  runReview(api, viewer, actor, id, input, clock, actorName);

// Only a trusted direct-channel adapter supplies identity and the live policy. The signed-in
// simulator never accepts an inbound envelope, and this boundary never returns the office board.
export async function inboundQuestion(api: Api, viewer: ViewerAccess, owner: { id: string; name: string },
  listingId: string, source: Inbound, command: { op: 'ask'; words: string } | { op: 'accept'; id: string; version: string }, clock: () => Date = () => new Date()) {
  if (![source.channel, source.conversationId, source.personId, source.messageId, owner.id, owner.name].every((value) => value?.trim())) return null;
  if (command.op !== 'ask' && command.op !== 'accept') return null;
  const result = await runReview(api, viewer, owner.id, listingId, command, clock, owner.name, source);
  if ('error' in result) return null;
  const pending = result.rows.find((q) => q.id === result.pendingId);
  return { reply: result.reply, pending: pending && { id: pending.id, version: result.pendingToken } };
}

export const recordPageQuestion = async (api: Api, viewer: ViewerAccess, actor: string, listingId: string, source: PageSource, words: string) => {
  const result = await runReview(api, viewer, actor, listingId, { op: 'ask', words }, () => new Date(), '', source);
  return !('error' in result);
};
