import { v4 } from 'uuid';

import { type Campaign, type CampaignBoard, type CampaignRequest } from 'src/marketing/contract';

export type CampaignDraft = Exclude<CampaignRequest, { action: 'list' }>;

export const newCampaign = (today: string, listingId: string | null): CampaignDraft => ({
  action: 'create', id: v4(), listingId: listingId ?? '', assigneeId: '', dueDate: today, blocker: '',
});

export const editCampaign = ({ id, listingId, assigneeId, dueDate, blocker, stage, revision, updatedAt }: Campaign): CampaignDraft => ({
  action: 'update', id, listingId, assigneeId, dueDate, blocker, stage, revision, updatedAt,
});

export const visibleCampaigns = (board: CampaignBoard, listingId: string | null, weekOnly: boolean, campaignId?: string) => {
  if (campaignId) return board.campaigns.filter((campaign) => campaign.id === campaignId);

  // Cairo dates arrive without a time. Count calendar days from Saturday, including across DST changes.
  const today = new Date(board.today);
  const saturday = today.getTime() - ((today.getUTCDay() + 1) % 7) * 86_400_000;
  const nextSaturday = saturday + 7 * 86_400_000;
  return board.campaigns.filter((campaign) => {
    if (listingId && campaign.listingId !== listingId) return false;
    const due = Date.parse(campaign.dueDate);
    return !weekOnly || (due >= saturday && due < nextSaturday);
  }).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
};
