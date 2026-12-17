import { describe, expect, it } from 'vitest';

import { dayLabel, isTrusted, LAPSE_DAYS, trustBadge, type TrustInput, visitKey } from 'src/trust/badge';

const NOW = new Date('2026-12-17T10:00:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const PHOTO = [{ fileId: 'photo-1' }];
// A listing with all three parts: papers seen 20 days ago, visited 5 days ago with that visit approved, confirmed
// 2 days ago.
const full: TrustInput = {
  status: 'AVAILABLE',
  dealType: 'SALE',
  lastConfirmedAt: ago(2),
  visitedAt: ago(5),
  visitPhoto: PHOTO,
  visitApprovedFor: visitKey(ago(5), PHOTO),
  papersCheckedAt: ago(20),
};

describe('the موثّق badge', () => {
  it('holds a sale for 30 days and a rent for 14 after the last confirmation', () => {
    expect(LAPSE_DAYS).toEqual({ SALE: 30, RENT: 14 });
    expect(trustBadge(full, NOW).trustedUntil?.toISOString()).toBe(ago(2 - 30));
    expect(trustBadge({ ...full, dealType: 'RENT' }, NOW).trustedUntil?.toISOString()).toBe(ago(2 - 14));
  });

  it('gives each part its own date', () => {
    const badge = trustBadge(full, NOW);
    expect(badge.earned).toBe(true);
    expect(badge.parts).toEqual({ papers: new Date(ago(20)), visited: new Date(ago(5)), confirmed: new Date(ago(2)) });
    expect(badge.showing).toBe(true);
  });

  it('has no end date while any part is missing, each part still dated', () => {
    for (const missing of ['papersCheckedAt', 'visitedAt', 'visitPhoto', 'visitApprovedFor', 'lastConfirmedAt'] as const) {
      const badge = trustBadge({ ...full, [missing]: null }, NOW);
      expect(badge, missing).toMatchObject({ earned: false, trustedUntil: null, showing: false });
    }
    expect(trustBadge({ ...full, papersCheckedAt: null }, NOW).parts.visited).toEqual(new Date(ago(5)));
  });

  it('counts a visit only while it is the exact time and photo Mohamed approved', () => {
    // A photo taken earlier but uploaded later, a backdated time, a later time, a swapped photo: each a new visit.
    for (const [what, change] of [
      ['an earlier time', { visitedAt: ago(9) }],
      ['a later time', { visitedAt: ago(1) }],
      ['a swapped photo', { visitPhoto: [{ fileId: 'photo-2' }] }],
    ] as const) {
      const badge = trustBadge({ ...full, ...change }, NOW);
      expect(badge.parts.visited, what).toBeNull();
      expect(badge.trustedUntil, what).toBeNull();
    }
    // The same moment spelled another way is the same visit.
    expect(trustBadge({ ...full, visitedAt: ago(5).replace('.000Z', 'Z') }, NOW).parts.visited).toEqual(new Date(ago(5)));
  });

  it('names a visit by its time and photo, and has no key without both', () => {
    expect(visitKey('2026-12-10T08:00:00Z', [{ fileId: 'f1' }])).toBe('2026-12-10T08:00:00.000Z|f1');
    expect(visitKey(null, [{ fileId: 'f1' }])).toBeNull();
    expect(visitKey('2026-12-10T08:00:00Z', [])).toBeNull();
    expect(visitKey('2026-12-10T08:00:00Z', null)).toBeNull();
    expect(visitKey('not a date', [{ fileId: 'f1' }])).toBeNull();
  });

  it('shows on an AVAILABLE listing only', () => {
    for (const status of ['RESERVED', 'SOLD', 'WITHDRAWN', 'UNCONFIRMED']) expect(trustBadge({ ...full, status }, NOW).trustedUntil, status).toBeNull();
  });

  it('keeps the end date of a lapsed badge, which no longer shows', () => {
    const lapsed = trustBadge({ ...full, lastConfirmedAt: ago(31) }, NOW);
    expect(lapsed.trustedUntil?.toISOString()).toBe(ago(1));
    expect(lapsed.showing).toBe(false);
  });

  it('reads an unknown deal type or a broken date as no badge', () => {
    expect(trustBadge({ ...full, dealType: null }, NOW).trustedUntil).toBeNull();
    expect(trustBadge({ ...full, lastConfirmedAt: 'not a date' }, NOW).trustedUntil).toBeNull();
  });
});

describe('isTrusted', () => {
  it('is true only while the end date is ahead', () => {
    expect(isTrusted(ago(-1), NOW)).toBe(true);
    expect(isTrusted(new Date(NOW.getTime() + 1), NOW)).toBe(true);
    expect(isTrusted(NOW, NOW)).toBe(false);
    expect(isTrusted(ago(1), NOW)).toBe(false);
    expect(isTrusted(null, NOW)).toBe(false);
    expect(isTrusted('garbage', NOW)).toBe(false);
  });
});

describe('dayLabel', () => {
  it('names the day on the Cairo calendar', () => {
    expect(dayLabel('2026-12-10T08:00:00Z')).toBe('10 ديسمبر');
    // 23:30 UTC on the 31st is already the 1st in Desouk.
    expect(dayLabel(new Date('2026-12-31T23:30:00Z'))).toBe('1 يناير');
  });
});
