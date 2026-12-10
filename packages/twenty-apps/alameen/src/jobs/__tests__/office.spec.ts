import { describe, expect, it } from 'vitest';

import type { Post } from 'src/jobs/broker';
import { countOffices, planOfficeWrites } from 'src/jobs/office';

const NOW = new Date('2026-12-10T12:00:00Z');
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * DAY).toISOString();
const post = (posterId: string, over: Partial<Post> = {}): Post => ({
  posterId,
  propertyId: null,
  source: 'FACEBOOK_GROUP',
  postUrl: null,
  seenAt: at(1),
  ...over,
});

describe('countOffices', () => {
  it('sums the posts of two posters in one office', () => {
    const companyOf = new Map([['A', 'office'], ['B', 'office']]);
    expect(countOffices([post('A'), post('A'), post('B')], companyOf, NOW)).toEqual(new Map([['office', 3]]));
  });

  it('leaves out our deals, referrals and posts older than a year', () => {
    const companyOf = new Map([['A', 'office']]);
    const posts = [post('A'), post('A', { source: 'OUR_DEAL' }), post('A', { source: 'REFERRAL' }), post('A', { seenAt: at(366) })];
    expect(countOffices(posts, companyOf, NOW)).toEqual(new Map([['office', 1]]));
  });

  it('ignores a poster with no company', () => {
    const companyOf = new Map<string, string | null>([['A', null]]);
    expect(countOffices([post('A'), post('unknown')], companyOf, NOW).size).toBe(0);
  });

  it('gives no entry to an office with nothing counted', () => {
    const companyOf = new Map([['A', 'office']]);
    expect(countOffices([post('A', { source: 'OUR_DEAL' })], companyOf, NOW).has('office')).toBe(false);
  });
});

describe('planOfficeWrites', () => {
  it('writes the offices whose stored value differs', () => {
    const offices = [{ id: 'a', listingsSeen: null }, { id: 'b', listingsSeen: 2 }, { id: 'c', listingsSeen: 5 }];
    expect(planOfficeWrites(offices, new Map([['a', 3], ['b', 2], ['c', 6]]))).toEqual([
      { id: 'a', value: 3 },
      { id: 'c', value: 6 },
    ]);
  });

  it('resets to null an office that holds a count and has none now', () => {
    expect(planOfficeWrites([{ id: 'a', listingsSeen: 4 }], new Map())).toEqual([{ id: 'a', value: null }]);
  });

  it('writes nothing when everything is equal', () => {
    expect(planOfficeWrites([{ id: 'a', listingsSeen: 4 }, { id: 'b', listingsSeen: null }], new Map([['a', 4]]))).toEqual([]);
  });
});
