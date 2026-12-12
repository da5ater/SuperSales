import { describe, expect, it } from 'vitest';

import { type WaitingMatch, waitingBuyers as waitingBuyersAt } from 'src/jobs/buyers-waiting';
import { SIGHTING_DAYS } from 'src/jobs/match';

const NOW = new Date('2026-12-12T12:00:00Z');
const DAY = 86_400_000;
const waitingBuyers = (matches: readonly WaitingMatch[]) => waitingBuyersAt(matches, NOW);

const match = (buyerId: string, overrides: Partial<WaitingMatch> = {}): WaitingMatch => ({
  status: 'NEW',
  fit: 'EXACT',
  buyer: { id: buyerId, name: `مشتري ${buyerId}`, buyerStage: 'QUALIFIED' },
  wish: { status: 'ACTIVE' },
  listing: { status: 'AVAILABLE' },
  sighting: null,
  ...overrides,
});

describe('waitingBuyers', () => {
  it('should count each buyer once when several of their wishes or offers match', () => {
    const buyers = waitingBuyers([match('a'), match('a', { fit: 'OVER_BUDGET' }), match('b')]);
    expect(buyers.map((b) => b.id)).toEqual(['a', 'b']);
    expect(buyers[0]).toMatchObject({ fit: 'EXACT', status: 'NEW' });
  });

  it('should keep only open matches (new, offered, interested)', () => {
    const buyers = waitingBuyers([
      match('new'),
      match('offered', { status: 'OFFERED' }),
      match('interested', { status: 'INTERESTED' }),
      match('no', { status: 'NOT_INTERESTED' }),
      match('gone', { status: 'DISMISSED' }),
    ]);
    expect(buyers.map((b) => b.id).sort()).toEqual(['interested', 'new', 'offered']);
  });

  it('should leave out a lost buyer, an inactive wish and a match whose buyer or wish was removed', () => {
    const buyers = waitingBuyers([
      match('lost', { buyer: { id: 'lost', name: 'x', buyerStage: 'LOST' } }),
      match('paused', { wish: { status: 'PAUSED' } }),
      match('no-wish', { wish: null }),
      { ...match('no-buyer'), buyer: null },
      match('ok'),
    ]);
    expect(buyers.map((b) => b.id)).toEqual(['ok']);
  });

  it('should still count a buyer whose only open match is closed on another offer', () => {
    const buyers = waitingBuyers([match('a', { status: 'NOT_INTERESTED' }), match('a', { status: 'OFFERED', fit: 'PRICE_UNKNOWN' })]);
    expect(buyers).toEqual([{ id: 'a', name: 'مشتري a', fit: 'PRICE_UNKNOWN', status: 'OFFERED' }]);
  });

  it('should list the closest fit first, then the furthest along, then by name', () => {
    const buyers = waitingBuyers([
      match('c', { fit: 'OTHER_CURRENCY' }),
      match('b', { fit: 'OVER_BUDGET' }),
      match('z', { status: 'NEW' }),
      match('y', { status: 'INTERESTED' }),
      match('x', { status: 'NEW' }),
    ]);
    expect(buyers.map((b) => b.id)).toEqual(['y', 'x', 'z', 'b', 'c']);
  });

  it('should leave out an offer the match job no longer reads as live', () => {
    const seen = (days: number) => ({ listing: null, sighting: { seenAt: new Date(NOW.getTime() - days * DAY).toISOString() } });
    const buyers = waitingBuyers([
      match('sold', { listing: { status: 'SOLD' } }),
      match('reserved', { listing: { status: 'RESERVED' } }),
      match('old-post', seen(SIGHTING_DAYS + 1)),
      match('no-offer', { listing: null, sighting: null }),
      match('fresh-post', seen(SIGHTING_DAYS)),
      match('available'),
    ]);
    expect(buyers.map((b) => b.id).sort()).toEqual(['available', 'fresh-post']);
  });

  it('should answer no buyers for no matches', () => {
    expect(waitingBuyers([])).toEqual([]);
  });
});
