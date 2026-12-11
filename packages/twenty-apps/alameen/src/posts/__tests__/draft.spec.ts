import { describe, expect, it } from 'vitest';

import { draftVersion, type NewMedia, planDrafts } from 'src/posts/draft';

const photo = (id: string, minute: number): NewMedia => ({ id, kind: 'PHOTO', createdAt: `2026-12-10T10:${String(minute).padStart(2, '0')}:00Z`, widthPx: null, heightPx: null, durationSeconds: null });
const video = (id: string, minute: number, width: number, height: number, seconds: number): NewMedia => ({ ...photo(id, minute), kind: 'VIDEO', widthPx: width, heightPx: height, durationSeconds: seconds });

describe('planDrafts', () => {
  it('makes every video a post of its own, a reel when vertical and short', () => {
    const plan = planDrafts([video('v2', 2, 1920, 1080, 40), video('v1', 1, 1080, 1920, 40)], []);
    expect(plan.create).toEqual([
      { firstMediaId: 'v1', postType: 'REEL', mediaIds: ['v1'] },
      { firstMediaId: 'v2', postType: 'VIDEO', mediaIds: ['v2'] },
    ]);
  });

  it('puts photos oldest first into posts of ten', () => {
    const photos = Array.from({ length: 12 }, (_, index) => photo(`p${String(index).padStart(2, '0')}`, 59 - index));
    const plan = planDrafts(photos, []);
    expect(plan.create.map((d) => [d.postType, d.mediaIds.length, d.firstMediaId])).toEqual([
      ['CAROUSEL', 10, 'p11'],
      ['CAROUSEL', 2, 'p01'],
    ]);
  });

  it('fills an open photo draft before starting another, and one photo is a photo post', () => {
    const plan = planDrafts([photo('a', 1), photo('b', 2), photo('c', 3)], [{ id: 'post-1', postType: 'CAROUSEL', mediaIds: Array.from({ length: 8 }, (_, i) => `x${i}`) }]);
    expect(plan.extend).toEqual([{ postId: 'post-1', postType: 'CAROUSEL', mediaIds: ['a', 'b'] }]);
    expect(plan.create).toEqual([{ firstMediaId: 'c', postType: 'PHOTO', mediaIds: ['c'] }]);
    expect(planDrafts([photo('a', 1)], [{ id: 'post-2', postType: 'PHOTO', mediaIds: ['z'] }]).extend).toEqual([
      { postId: 'post-2', postType: 'CAROUSEL', mediaIds: ['a'] },
    ]);
  });

  it('never adds photos to a video draft', () => {
    const plan = planDrafts([photo('a', 1)], [{ id: 'reel', postType: 'REEL', mediaIds: ['v'] }]);
    expect(plan.extend).toEqual([]);
    expect(plan.create).toEqual([{ firstMediaId: 'a', postType: 'PHOTO', mediaIds: ['a'] }]);
  });
});

describe('draftVersion', () => {
  it('changes with the caption, the files and the error, not with the files\' order', () => {
    const base = draftVersion('كلام', ['a', 'b'], null);
    expect(draftVersion('كلام', ['b', 'a'], null)).toBe(base);
    expect(draftVersion('كلام تاني', ['a', 'b'], null)).not.toBe(base);
    expect(draftVersion('كلام', ['a'], null)).not.toBe(base);
    expect(draftVersion('كلام', ['a', 'b'], 'فشل')).not.toBe(base);
    expect(draftVersion(null, [], null)).toMatch(/^0-/);
  });
});
