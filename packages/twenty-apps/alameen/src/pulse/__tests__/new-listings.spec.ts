import { describe, expect, it } from 'vitest';

import { isNew, type ListingRow, msUntilNextExpiry, newestAt, NEW_WINDOW_MS, selectNew, toCard, userIdOfToken } from 'src/pulse/new-listings';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const HOUR = 3_600_000;

const row = (id: string, over: Partial<ListingRow> = {}): ListingRow => ({
  id,
  name: `عرض ${id}`,
  createdAt: ago(HOUR),
  listedAt: null,
  status: 'AVAILABLE',
  dealType: 'SALE',
  askingPrice: { amountMicros: 1_200_000_000_000, currencyCode: 'EGP' },
  property: { area: { name: 'الحي الأول' } },
  sourcedBy: null,
  createdBy: { name: 'أحمد', source: 'API' },
  ...over,
});

describe('isNew', () => {
  it('counts exactly 48 hours ago and not a millisecond before', () => {
    expect(isNew(row('a', { createdAt: ago(NEW_WINDOW_MS) }), NOW)).toBe(true);
    expect(isNew(row('a', { createdAt: ago(NEW_WINDOW_MS + 1) }), NOW)).toBe(false);
  });

  it('is new when either the created or the listed date is in the window', () => {
    expect(isNew(row('a', { createdAt: ago(49 * HOUR), listedAt: ago(47 * HOUR) }), NOW)).toBe(true);
    expect(isNew(row('a', { createdAt: ago(47 * HOUR), listedAt: ago(90 * HOUR) }), NOW)).toBe(true);
    expect(isNew(row('a', { createdAt: ago(49 * HOUR), listedAt: ago(60 * HOUR) }), NOW)).toBe(false);
    expect(isNew(row('a', { createdAt: ago(49 * HOUR), listedAt: null }), NOW)).toBe(false);
  });

  it('ignores a listed date that has not come yet', () => {
    const future = new Date(NOW.getTime() + 5 * HOUR).toISOString();
    expect(newestAt(row('a', { createdAt: ago(2 * HOUR), listedAt: future }), NOW)).toBe(NOW.getTime() - 2 * HOUR);
    expect(isNew(row('a', { createdAt: ago(60 * HOUR), listedAt: future }), NOW)).toBe(false);
  });
});

describe('selectNew', () => {
  it('lists newest first by the later of createdAt and listedAt', () => {
    const rows = [
      row('old-made', { createdAt: ago(10 * HOUR) }),
      row('listed-late', { createdAt: ago(40 * HOUR), listedAt: ago(2 * HOUR) }),
      row('just-made', { createdAt: ago(HOUR) }),
    ];
    expect(selectNew(rows, new Set(), NOW).map((r) => r.id)).toEqual(['just-made', 'listed-late', 'old-made']);
  });

  it('leaves out what this user opened, a withdrawn or sold listing and what is out of the window', () => {
    const rows = [
      row('seen'),
      row('withdrawn', { status: 'WITHDRAWN' }),
      row('sold', { status: 'SOLD' }),
      row('stale', { createdAt: ago(49 * HOUR) }),
      row('reserved', { status: 'RESERVED' }),
      row('unconfirmed', { status: 'UNCONFIRMED' }),
      row('no-status', { status: null }),
    ];
    expect(selectNew(rows, new Set(['seen']), NOW).map((r) => r.id).sort()).toEqual(['no-status', 'reserved', 'unconfirmed']);
  });

  it('breaks a tie by id and stops at the limit', () => {
    const rows = ['c', 'a', 'b'].map((id) => row(id, { createdAt: ago(HOUR) }));
    expect(selectNew(rows, new Set(), NOW).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(selectNew(rows, new Set(), NOW, 2)).toHaveLength(2);
  });
});

describe('toCard', () => {
  it('says area, price, deal, who and the channel', () => {
    expect(toCard(row('a'), 'http://x/p.webp', NOW)).toMatchObject({
      name: 'عرض a',
      area: 'الحي الأول',
      price: '1,200,000 ج',
      deal: 'بيع',
      sourcedBy: null,
      recordedBy: 'أحمد',
      channel: 'API',
      photoUrl: 'http://x/p.webp',
    });
  });

  it('keeps the introducer and the person entering the listing separate', () => {
    const card = toCard(row('a', { sourcedBy: { name: { firstName: 'سمير', lastName: 'علي' } } }), null, NOW);
    expect(card).toMatchObject({ sourcedBy: 'سمير علي', recordedBy: 'أحمد' });
    expect(card.photoUrl).toBeNull();
  });

  it('leaves out what the record does not say', () => {
    const card = toCard(row('a', { name: ' ', askingPrice: null, property: null, dealType: null, createdBy: { name: '', source: 'EMAIL' } }), null, NOW);
    expect(card).toMatchObject({ name: 'عرض من غير اسم', area: null, price: null, deal: null, sourcedBy: null, recordedBy: null, channel: null });
  });

  it('maps every channel Twenty names in Arabic', () => {
    const channel = (source: string) => toCard(row('a', { createdBy: { name: null, source } }), null, NOW).channel;
    expect([channel('MANUAL'), channel('IMPORT'), channel('APPLICATION'), channel('WORKFLOW')]).toEqual(['يدوي', 'استيراد', 'تطبيق', 'سير عمل']);
  });
});

describe('userIdOfToken', () => {
  const token = (payload: object) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;

  it('reads the user the server put in the token', () => {
    expect(userIdOfToken(token({ userId: 'u-1', workspaceId: 'w' }))).toBe('u-1');
  });

  it('is null for a token with no user and for anything that is not a token', () => {
    expect(userIdOfToken(token({ workspaceId: 'w' }))).toBeNull();
    expect(userIdOfToken(token({ userId: 5 }))).toBeNull();
    expect(userIdOfToken('nonsense')).toBeNull();
    expect(userIdOfToken(undefined)).toBeNull();
  });
});

describe('msUntilNextExpiry', () => {
  it('waits for the card that passes 48 h first, one second after the edge', () => {
    const at = (hoursAgo: number) => ({ at: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString() });
    expect(msUntilNextExpiry([at(1), at(47), at(10)], NOW)).toBe(3_600_000 + 1000);
  });

  it('has nothing to wait for with no cards', () => {
    expect(msUntilNextExpiry([], NOW)).toBeNull();
  });

  it('ignores a card already past 48 h', () => {
    expect(msUntilNextExpiry([{ at: new Date(NOW.getTime() - NEW_WINDOW_MS - 5000).toISOString() }], NOW)).toBeNull();
  });
});
