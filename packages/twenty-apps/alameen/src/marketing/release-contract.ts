export const channels = ['FACEBOOK_PAGE', 'INSTAGRAM', 'TIKTOK', 'FACEBOOK_GROUP', 'WHATSAPP_STATUS', 'MANUAL'] as const;
export type Channel = typeof channels[number];
export type Slot = {
  channel: Channel;
  account: string;
  format: 'REEL' | 'PHOTO';
  photoId: string | null;
  copy: string;
  cairo: string;
};
export type ReleaseReceipt = {
  id: string;
  postId?: string;
  integrationId?: string;
  acceptedAt: string;
  link: string | null;
  version: string;
  publisher: 'manual' | 'postiz-test';
  campaignId: string;
  listingId: string;
  mediaRevision: number;
  cutId: string;
  exportId: string;
  sha256: string;
  channel: Channel;
  account: string;
};
type DeliveryStatus = 'MANUAL' | 'DISCONNECTED' | 'SCHEDULED' | 'UNCERTAIN' | 'FAILED' | 'CANCELLED' | 'CONFIRMED';
export type Release = Slot & {
  id: string;
  version: string;
  simulated?: boolean;
  receipt?: ReleaseReceipt;
  url: string | null;
} & (
  | { status: 'UNVERIFIED'; lastStatus?: DeliveryStatus }
  | { status: 'REVIEW' | 'STALE' | 'STOPPED' | DeliveryStatus; lastStatus?: never }
);
export type ReleaseCalendar = {
  campaignId: string;
  name: string;
  revision: number;
  terms: string;
  available: boolean;
  reel: string | null;
  photos: { id: string; name: string; url: string }[];
  entries: Release[];
  cancellations: { id: string; account: string; cairo: string; channel: Channel }[];
};
export type ReleaseRequest =
  | { action: 'list'; campaignId?: string; pendingOnly?: boolean }
  | ({ campaignId: string; revision: number } & (
    | { action: 'save'; id?: string; slot: Slot }
    | { action: 'cancel'; id: string }
    | { action: 'approve' | 'simulate' | 'retry' | 'reconcile'; id: string; version: string }
    | { action: 'confirm'; id: string; version: string; link?: string }
  ));
export type ReleaseReply =
  | { ok: true; calendars: ReleaseCalendar[]; changed: boolean }
  | { ok: false; changed?: boolean; reason: 'forbidden' | 'invalid' | 'conflict' | 'failed' | 'unavailable' | 'setup' };

export const validPostLink = (link: string): boolean => {
  if (link.length > 2048 || !/^https:\/\/[^/\s\\]/i.test(link) || /[\s\\]/.test(link)) return false;
  try {
    const url = new URL(link);
    return !url.username && !url.password;
  } catch {
    return false;
  }
};
