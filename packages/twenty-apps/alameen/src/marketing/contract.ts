export const STAGES = ['PLAN', 'EDIT', 'REVIEW', 'SCHEDULED', 'FOLLOW_UP'] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  PLAN: 'خطة',
  EDIT: 'مونتاج',
  REVIEW: 'مراجعة',
  SCHEDULED: 'مجدول',
  FOLLOW_UP: 'متابعة',
};

export type Campaign = {
  id: string;
  name: string;
  listingId: string;
  assigneeId: string;
  dueDate: string;
  blocker: string;
  stage: Stage;
  revision: number;
  updatedAt: string;
};

export type CampaignListing = { id: string; name: string; propertyId: string | null; thumbnail: string | null };
export type CampaignMember = { id: string; name: string };
export type CampaignBoard = {
  campaigns: Campaign[];
  listings: CampaignListing[];
  members: CampaignMember[];
  today: string;
};

type Assignment = Pick<Campaign, 'id' | 'listingId' | 'assigneeId' | 'dueDate' | 'blocker'>;
export type CampaignRequest =
  | { action: 'list' }
  | ({ action: 'create' } & Assignment)
  | ({ action: 'update' } & Assignment & Pick<Campaign, 'stage' | 'revision' | 'updatedAt'>);

export type CampaignReply =
  | { ok: true; board: CampaignBoard }
  | { ok: false; reason: 'forbidden' | 'invalid' | 'unavailable' | 'conflict' | 'failed' };
