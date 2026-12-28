export type Asset = {
  id: string;
  fileId: string;
  name: string;
  kind: 'VIDEO' | 'PHOTO';
  stage: 'RAW' | 'EDITED';
  url: string;
  durationSeconds: number | null;
};

export type Edit = {
  shots: string[];
  photos: string[];
  start: number;
  end: number;
  cover: number;
  subtitle: string;
};

export type Cut = Edit & {
  id: string;
  parentId: string | null;
  exportId: string | null;
  sha256: string | null;
};

export type MediaState = {
  revision: number;
  media: Asset[];
  cuts: Cut[];
  selected: string | null;
  approved: string | null;
};

export type MediaRequest = { campaignId: string } & (
  | { action: 'list' }
  | { action: 'save'; revision: number; edit: Edit }
  | { action: 'export'; revision: number; mediaId: string }
  | { action: 'approve'; sha256: string; revision: number; cutId: string }
  | { action: 'preview' | 'render' | 'restore'; revision: number; cutId: string }
);

export type ApprovedExport = {
  campaignId: string;
  listingId: string;
  revision: number;
  cutId: string;
  exportId: string;
  sha256: string;
  url: string;
};

export type MediaReply =
  | { ok: true; state: MediaState }
  | { ok: true; preview: ApprovedExport }
  | { ok: false; reason: 'forbidden' | 'invalid' | 'unavailable' | 'conflict' | 'failed' | 'setup' };
