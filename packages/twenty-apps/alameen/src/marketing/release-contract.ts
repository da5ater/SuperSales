export type Channel = 'FACEBOOK_PAGE' | 'INSTAGRAM' | 'TIKTOK' | 'FACEBOOK_GROUP' | 'WHATSAPP_STATUS' | 'MANUAL';
export type Slot = {
  channel: Channel;
  account: string;
  format: 'REEL' | 'PHOTO';
  photoId: string | null;
  copy: string;
  cairo: string;
};
export type Release = Slot & {
  id: string;
  version: string;
  status: 'UNVERIFIED' | 'REVIEW' | 'STALE' | 'STOPPED' | 'MANUAL' | 'DISCONNECTED' | 'SCHEDULED';
  url: string | null;
};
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
    | { action: 'approve'; id: string; version: string }
  ));
export type ReleaseReply =
  | { ok: true; calendars: ReleaseCalendar[] }
  | { ok: false; reason: 'forbidden' | 'invalid' | 'conflict' | 'failed' | 'unavailable' | 'setup' };
