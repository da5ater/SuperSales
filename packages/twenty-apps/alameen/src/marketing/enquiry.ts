import { type Evidence, type Listing, pageAnswer, pageQuestion } from 'src/connections/page-answer';
import type { ReleaseCalendar, ReleaseReceipt } from 'src/marketing/release-contract';
import { topicOf } from 'src/vivia/answer';

export type ChatwootComment = {
  account: string;
  post: string;
  conversationId: string;
  messageId: string;
  words: string;
};

type Turn = { receivedAt?: string; repliedAt?: string; messageId: string; words: string; reply?: string; privateQuestion?: string };
export type Enquiry = {
  conversationId: string;
  buyerId: string;
  receipt: ReleaseReceipt;
  turns: Turn[];
} & (
  | { status: 'ANSWERED' | 'UNANSWERED' | 'TRANSFERRED' }
  | { status: 'BOOKED' | 'HELD' | 'NO_SHOW'; viewingId: string }
);

export const findPost = (calendars: ReleaseCalendar[], comment: ChatwootComment) => {
  if (!comment.post.trim()) return null;
  const matches = calendars.flatMap((calendar) => calendar.entries.flatMap((entry) => {
    const receipt = entry.receipt;
    if (entry.status !== 'CONFIRMED' || !receipt || receipt.campaignId !== calendar.campaignId ||
        !receipt.version || receipt.version !== entry.version || receipt.channel !== 'FACEBOOK_PAGE' ||
        entry.channel !== receipt.channel || entry.account !== receipt.account || receipt.account !== comment.account ||
        comment.post !== (receipt.publisher === 'manual' ? receipt.link : receipt.id)) return [];
    return [{ receipt, caption: calendar.available && entry.url ? entry.copy : null }];
  }));
  return matches.length === 1 ? matches[0] : null;
};

type Context = {
  calendars: ReleaseCalendar[];
  buyerId: string;
  listing: Listing;
  evidence: Evidence[];
  now: Date;
  repliesAllowed: boolean;
};

export const receiveComment = (
  previous: Enquiry | null, comment: ChatwootComment, context: Context,
): Enquiry | { status: 'UNRESOLVED' } => {
  const { buyerId, listing, evidence, now, calendars, repliesAllowed } = context;
  const { conversationId, messageId, words } = comment;
  const post = findPost(calendars, comment);
  if (!post || !buyerId || !conversationId || !messageId || !words.trim() || post.receipt.listingId !== listing.id ||
      (previous && (previous.conversationId !== conversationId || previous.buyerId !== buyerId ||
        previous.receipt.campaignId !== post.receipt.campaignId || previous.receipt.version !== post.receipt.version))) {
    return { status: 'UNRESOLVED' };
  }
  if (previous?.turns.some((turn) => turn.messageId === messageId)) return previous;

  const turn: Turn = { messageId, words, receivedAt: now.toISOString() };
  const turns = [...(previous?.turns ?? []), turn];
  if (previous && previous.status !== 'ANSWERED' && previous.status !== 'UNANSWERED') return { ...previous, turns };

  const { receipt, caption } = post;
  if (repliesAllowed && caption) {
    const answer = pageAnswer(words, listing, caption, evidence, now,
      [receipt.campaignId, receipt.version, conversationId, messageId]);
    if (answer.text) {
      turn.reply = answer.text;
      turn.repliedAt = now.toISOString();
    }
  }
  if (!turn.reply) {
    const question = topicOf(pageQuestion(words)) ?? words.trim();
    if (!previous?.turns.some((item) => item.privateQuestion === question)) turn.privateQuestion = question;
  }
  return { conversationId, buyerId, receipt, turns, status: turns.every((item) => item.reply) ? 'ANSWERED' : 'UNANSWERED' };
};

export const transfer = (enquiry: Enquiry): Enquiry =>
  enquiry.status === 'ANSWERED' || enquiry.status === 'UNANSWERED' ? { ...enquiry, status: 'TRANSFERRED' } : enquiry;

type Viewing = { id: string; buyerId: string; listingId: string; status: string };

export const followViewing = (enquiry: Enquiry, viewing: Viewing): Enquiry => {
  if (!viewing.id || viewing.buyerId !== enquiry.buyerId || viewing.listingId !== enquiry.receipt.listingId) return enquiry;
  if (enquiry.status === 'TRANSFERRED' && (viewing.status === 'BOOKED' || viewing.status === 'CONFIRMED')) {
    return { ...enquiry, status: 'BOOKED', viewingId: viewing.id };
  }
  if (enquiry.status !== 'BOOKED' || enquiry.viewingId !== viewing.id) return enquiry;
  if (viewing.status === 'DONE') return { ...enquiry, status: 'HELD' };
  if (viewing.status === 'NO_SHOW') return { ...enquiry, status: 'NO_SHOW' };
  return enquiry;
};
