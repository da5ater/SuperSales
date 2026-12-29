import { expect, it } from 'vitest';

import { draftFor, moveEarlier, toEdit } from 'src/marketing/cut-draft';

const cut = {
  shots: ['lobby', 'flat'], photos: ['door', 'view'], subtitle: 'شقة وسط البلد', start: 0.5, end: 3.5, cover: 2.5,
};

it('corrects the Arabic subtitle and cover without modifying an earlier export', () => {
  const previous = { ...cut, subtitle: 'شقة وسط البلدة', cover: 1, exportId: 'old' };
  const draft = draftFor(previous);
  expect(toEdit({ ...draft, subtitle: cut.subtitle, cover: '٢٫٥' })).toEqual(cut);
  expect(previous.cover).toBe(1);
  expect(previous.subtitle).toBe('شقة وسط البلدة');
});

it('preserves shot and photo order independently across edits', () => {
  const draft = draftFor(cut);
  expect(moveEarlier(draft.shots, 'flat')).toEqual(['flat', 'lobby']);
  expect(moveEarlier(draft.photos, 'view')).toEqual(['view', 'door']);
  expect(toEdit(draft)).toEqual(cut);
});

it.each([{ start: '' }, { cover: '3.5' }, { end: '0.1' }, { cover: '0' }, { shots: [] }, { subtitle: '  ' }])(
  'rejects incomplete cuts and covers outside the trim %j', (change) => {
    expect(toEdit({ ...draftFor(cut), ...change })).toBeNull();
  },
);
