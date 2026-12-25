import { typeFacts } from 'src/fields/type-facts';
import { staleBefore } from 'src/jobs/freshness';

export const prompts = {
  gas: 'الشقة فيها عداد غاز؟',
  terms: 'ينفع تقسيط على ٥ سنين؟',
  floor: 'الدور كام؟',
  rooms: 'عدد الأوض كام؟',
  size: 'المساحة كام؟',
};
export type Topic = keyof typeof prompts;
export const topics = Object.keys(prompts) as Topic[];
export const appliesToProperty = (topic: Topic, propertyType?: string | null) => {
  const facts = typeFacts(propertyType);
  if (topic === 'gas') return facts.includes('rooms');
  return (topic !== 'rooms' && topic !== 'floor') || facts.includes(topic);
};
export const topicOf = (words: string) => topics.find((topic) =>
  prompts[topic].slice(0, -1) === (words ?? '').trim().replace(/\s*\(عينة\)$/, '').replace(/[؟?]$/, '').replace('5', '٥').replace(/\s+/g, ' '));

export const answers = {
  gas: { yes: 'أيوه، عداد غاز متركب', no: 'مفيش عداد غاز متركب.' },
  terms: { yes: 'ينفع التقسيط على ٥ سنين.', no: 'التقسيط على ٥ سنين مش متاح.' },
};
export type Approval = {
  id: string; listingId: string; propertyId: string; topic: keyof typeof answers;
  decision: 'yes' | 'no'; source: 'owner' | 'document'; from: number; until: number;
};
type Listing = { id: string; status?: unknown; lastConfirmedAt: string; installmentYears?: unknown };
type Candidate = { id: string; listingId?: unknown; question?: unknown; answer?: unknown; answerApproval?: unknown };
export const approvalWindow = 7 * 86400000;

export const approved = (row: Candidate, listing: Listing, propertyId: unknown, now: Date) => {
  if (!propertyId || row.listingId !== listing.id || listing.status !== 'AVAILABLE' ||
      !(new Date(listing.lastConfirmedAt) > staleBefore(now) && new Date(listing.lastConfirmedAt) <= now) ||
      typeof row.question !== 'string' || typeof row.answerApproval !== 'string') return null;
  let proof: Approval;
  try { proof = JSON.parse(row.answerApproval); } catch { return null; }
  if (!proof || proof.id !== row.id || proof.propertyId !== propertyId || proof.listingId !== listing.id ||
      !['owner', 'document'].includes(proof.source) || !['yes', 'no'].includes(proof.decision) ||
      !Number.isFinite(proof.from) || proof.from > +now || proof.until !== proof.from + approvalWindow || proof.until <= +now ||
      (proof.topic !== 'gas' && proof.topic !== 'terms') || topicOf(row.question) !== proof.topic) return null;
  if (proof.topic === 'terms' && listing.installmentYears != null &&
      (proof.decision === 'yes' ? Number(listing.installmentYears) !== 5 : Number(listing.installmentYears) === 5)) return null;
  const answer = answers[proof.topic][proof.decision];
  return row.answer === answer ? { question: prompts[proof.topic], answer } : null;
};

export type Command = { op: 'read' | 'record' | 'ask' | 'accept' | 'resolve' | 'approve' | 'withdraw' | 'conflict' | 'expire';
  buyerId?: string; viewingId?: string; resolution?: string; id?: string; version?: string; words?: string; conversation?: string; source?: Approval['source'];
  evidence?: string; decision?: Approval['decision']; propertyId?: string; revision?: string | null };

export type Board = {
  buyers: { id: string; name: string; buyerId: string }[];
  pendingToken: string; reply: string; pendingId: string; propertyId: string; to: string; person: string | null;
  rows: {
    id: string; version: string; topic?: Topic; question: string; answer: string; origin: string;
    publicAnswer?: string; evidence?: string; at?: string; status: string;
    waiters: { conversation: string; label: string; viewingId?: string; sources: string[]; person?: string; words: string[]; owner: string; resolvedAt?: string; resolution?: string }[];
  }[];
};
