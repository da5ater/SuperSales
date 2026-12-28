import { expect, it } from 'vitest';
import { validate } from 'uuid';

import { editCampaign, newCampaign, visibleCampaigns } from 'src/marketing/board';
import { type Campaign, type CampaignBoard } from 'src/marketing/contract';

const flat: Campaign = {
  id: 'first', listingId: 'flat', name: 'بيع شقة وسط البلد (عينة)', assigneeId: 'brother', stage: 'PLAN',
  dueDate: '2027-01-01', blocker: '', revision: 3, updatedAt: '2026-12-31T09:00:00.123Z',
};

const board: CampaignBoard = {
  today: '2026-12-31', members: [], listings: [],
  campaigns: [
    flat,
    { ...flat, id: 'other', listingId: 'other-flat', dueDate: '2026-12-31' },
    { ...flat, id: 'last-week', dueDate: '2026-12-25' },
    { ...flat, id: 'next-week', dueDate: '2027-01-02' },
    { ...flat, id: 'second', dueDate: '2026-12-26' },
  ],
};

it('keeps Saturday through Friday in Cairo across New Year, earliest due first', () => {
  expect(visibleCampaigns(board, null, true).map(({ id }) => id)).toEqual(['second', 'other', 'first']);
  expect(visibleCampaigns({ ...board, today: '2027-01-02' }, null, true).map(({ id }) => id)).toEqual(['next-week']);
});

it('resumes all campaigns for just this listing, including two in the same week', () => {
  expect(visibleCampaigns(board, 'flat', true).map(({ id }) => id)).toEqual(['second', 'first']);
  expect(visibleCampaigns(board, 'flat', false).map(({ id }) => id)).toEqual(['last-week', 'second', 'first', 'next-week']);
  expect(visibleCampaigns(board, 'other-flat', false).map(({ id }) => id)).toEqual(['other']);
});

it('shows only the selected campaign on its record page, even when the listing has several', () => {
  expect(visibleCampaigns(board, null, false, flat.id)).toEqual([flat]);
  expect(visibleCampaigns(board, null, false, 'unavailable')).toEqual([]);
});

it('opens a separate create intent each time, prefilled from the listing and Cairo day', () => {
  const draft = newCampaign(board.today, 'flat');
  expect(draft).toMatchObject({ action: 'create', listingId: 'flat', dueDate: '2026-12-31' });
  expect(validate(draft.id)).toBe(true);
  expect(newCampaign(board.today, 'flat').id).not.toBe(draft.id);
  expect(newCampaign(board.today, null)).toMatchObject({ listingId: '' });
});

it('submits the listing, version and assignment the operator saw', () => {
  expect(editCampaign(flat)).toEqual({
    action: 'update', id: 'first', listingId: 'flat', updatedAt: '2026-12-31T09:00:00.123Z',
    assigneeId: 'brother', dueDate: '2027-01-01', stage: 'PLAN', revision: 3, blocker: '',
  });
});
