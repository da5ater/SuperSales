export type InboxRequest = { campaignId: string; version: string } & (
  | { action: 'list' }
  | { action: 'receive'; simulated: true; event: 'message_created'; conversation: { id: string };
      id: string; account: string; post: string; content: string }
  | { action: 'transfer' | 'claim' | 'book' | 'held' | 'no-show'; conversationId: string }
);

export type Thread = {
  conversationId: string;
  buyerId: string;
  buyer: string;
  listingId: string;
  listing: string;
  turns: { messageId: string; words: string; reply?: string; privateQuestion?: string }[];
  status: 'ANSWERED' | 'UNANSWERED' | 'TRANSFERRED' | 'BOOKED' | 'HELD' | 'NO_SHOW' | 'UNRESOLVED';
  claimed: boolean;
  mine: boolean;
  viewingId?: string;
};

export type InboxReply =
  | { ok: false; reason: 'forbidden' | 'invalid' | 'conflict' | 'failed' | 'unresolved' }
  | { ok: true; revision: number; updatedFrom?: number; held: number; threads: Thread[] };
