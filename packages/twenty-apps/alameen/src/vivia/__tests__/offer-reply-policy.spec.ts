import { describe, expect, it } from 'vitest';

import { changeOfferPolicy, decideOfferClaim } from 'src/vivia/offer-reply-policy';

const target = { workspaceId: 'office', listingId: 'sale', propertyId: 'garden', revision: 'r1' };
const offer = { ...target, name: 'Garden sale', choice: 'confirmed', available: true, canManage: true } as const;
const withdraw = { type: 'withdraw', confirmedName: offer.name, stopMarketingAndReplies: true } as const;
const size = { field: 'sizeM2' } as const;
const garden = {
  ...offer, direction: 'inbound', audience: 'direct', channelAllowed: true, consent: true,
  optedOut: false, humanTakeover: false, paused: false, unambiguous: true, fresh: true, alreadySent: false,
  progress: 13 / 16,
  permittedFacts: { sizeM2: 90, floor: null, askingPrice: null, videoIds: [] as string[] },
} as const;
const complete = {
  ...garden, progress: 1,
  permittedFacts: { sizeM2: 90, floor: 0, askingPrice: { amountMicros: 5000000, currencyCode: 'EGP' }, videoIds: ['edited'] },
};

describe('per-offer permission', () => {
  it('answers size at Garden 13/16 without inventing a floor, price or clip', () => {
    expect(decideOfferClaim(target, garden, size)).toBe('allow');
    expect(decideOfferClaim(target, garden, { field: 'floor' })).toBe('unknown-floor');
    expect(decideOfferClaim(target, garden, { field: 'askingPrice' })).toBe('unknown-price');
    expect(decideOfferClaim(target, garden, { field: 'video', id: 'edited' })).toBe('no-public-video');
  });

  it('accepts ground floor, confirmed price and only the permitted edited clip', () => {
    expect(decideOfferClaim(target, complete, { field: 'floor' })).toBe('allow');
    const overflow = { ...complete, permittedFacts: { ...complete.permittedFacts, floor: 2147483648 } };
    expect(decideOfferClaim(target, overflow, { field: 'floor' })).toBe('unknown-floor');
    expect(decideOfferClaim(target, complete, { field: 'askingPrice' })).toBe('allow');
    expect(decideOfferClaim(target, complete, { field: 'video', id: 'edited' })).toBe('allow');
    expect(decideOfferClaim(target, complete, { field: 'video', id: 'private' })).toBe('no-public-video');
  });

  it('keeps paused and legacy offers closed after completion until an authorized choice', () => {
    expect(changeOfferPolicy(target, offer, { type: 'pause' })).toEqual({ result: 'change', choice: 'paused' });
    for (const choice of ['paused', null] as const) {
      expect(decideOfferClaim(target, { ...complete, choice }, size)).toBe('paused');
      expect(changeOfferPolicy(target, { ...offer, choice, canManage: false }, { type: 'allow' }).result).toBe('forbidden');
      expect(changeOfferPolicy(target, { ...offer, choice }, { type: 'allow' })).toEqual({ result: 'change', choice: 'confirmed' });
    }
    expect(changeOfferPolicy(target, { ...offer, available: false }, { type: 'allow' }).result).toBe('unavailable');
  });

  it('requires the exact named consequence and makes cancellation a no-op', () => {
    expect(changeOfferPolicy(target, offer, { type: 'cancel' })).toEqual({ result: 'cancelled' });
    expect(changeOfferPolicy(target, { ...offer, available: false }, withdraw).result).toBe('unavailable');
    expect(changeOfferPolicy(target, offer, { ...withdraw, confirmedName: 'Garden rental' }).result).toBe('confirmation-required');
    expect(changeOfferPolicy(target, { ...offer, canManage: false }, withdraw).result).toBe('forbidden');
    expect(changeOfferPolicy(target, offer, withdraw)).toEqual({ result: 'change', choice: 'withdrawn', stopMarketing: true });
    const withdrawn = { ...complete, choice: 'withdrawn' } as const;
    expect(decideOfferClaim(target, withdrawn, size)).toBe('withdrawn');
    const rental = { ...complete, listingId: 'rental' };
    expect(decideOfferClaim(rental, rental, size)).toBe('allow');
    expect(changeOfferPolicy(target, withdrawn, { type: 'allow' }).result).toBe('withdrawn');
    expect(changeOfferPolicy(target, { ...withdrawn, canManage: false }, { type: 'recover' }).result).toBe('forbidden');
    expect(changeOfferPolicy(target, withdrawn, { type: 'recover' })).toEqual({ result: 'change', choice: 'paused' });
  });

  it.each(['workspaceId', 'listingId', 'propertyId', 'revision'] as const)('rejects changed or blank %s for edits and queued claims', key => {
    const changed = { ...complete, [key]: 'other' };
    expect(changeOfferPolicy(target, changed, withdraw).result).toBe('stale');
    expect(decideOfferClaim(target, changed, size)).toBe('stale');
    const blank = { ...complete, [key]: ' ' };
    expect(changeOfferPolicy(blank, blank, withdraw).result).toBe('stale');
    expect(decideOfferClaim(blank, blank, size)).toBe('stale');
  });

  it('rechecks live eligibility even for complete offers', () => {
    for (const change of [
      { fresh: false }, { available: false }, { unambiguous: false }, { alreadySent: true }, { permittedFacts: null },
      { direction: 'outbound' }, { audience: 'group' }, { channelAllowed: false }, { consent: false },
      { optedOut: true }, { humanTakeover: true }, { paused: true },
    ] as const) expect(decideOfferClaim(target, { ...complete, ...change }, size)).not.toBe('allow');
  });
});
