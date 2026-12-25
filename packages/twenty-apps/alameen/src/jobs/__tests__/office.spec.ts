import { describe, expect, it } from 'vitest';

import { countOffices, type OfficeSighting, planOfficeWrites } from 'src/jobs/office';

const NOW = new Date('2026-12-10T12:00:00Z');
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * DAY).toISOString();
let nextId = 0;
const post = (posterId: string, over: Partial<OfficeSighting> = {}): OfficeSighting => ({
  id: String(++nextId),
  posterId,
  source: 'FACEBOOK_GROUP',
  seenAt: at(1),
  ...over,
});

describe('countOffices', () => {
  it('counts the original and its observation once, and a separate office post once more', () => {
    const companyOf = new Map([['A', 'office']]);
    const seen = post('A', { seenAt: at(10) });
    const original = { officeId: 'office', sightingId: seen.id, postedAt: at(11) };
    const standalone = { ...original, sightingId: null };
    expect(countOffices([seen], companyOf, NOW).get('office')).toBe(1);
    expect(countOffices([seen], companyOf, NOW, [original]).get('office')).toBe(1);
    const recount = () => countOffices([seen], companyOf, NOW, [original, standalone]);
    expect(recount().get('office')).toBe(2);
    expect(planOfficeWrites([{ id: 'office', listingsSeen: 2 }], recount())).toEqual([]);
    expect(countOffices([seen], companyOf, new Date(NOW.getTime() + 356 * DAY), [original]).size).toBe(0);
  });

  it('matches only a qualifying observation for the same office and preserves an independently valid post', () => {
    const companyOf = new Map([['A', 'office']]);
    const seen = post('A');
    const other = { officeId: 'other', sightingId: seen.id, postedAt: at(1) };
    expect(countOffices([seen], companyOf, NOW, [other])).toEqual(new Map([['office', 1], ['other', 1]]));
    const original = { ...other, officeId: 'office' };
    expect(countOffices([{ ...seen, seenAt: at(366) }], companyOf, NOW, [original]).get('office')).toBe(1);
    expect(countOffices([seen], companyOf, NOW, [{ ...original, postedAt: at(366) }]).get('office')).toBe(1);
    expect(countOffices([seen], companyOf, NOW, [{ ...original, sightingId: 'unrelated' }]).get('office')).toBe(2);
  });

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
