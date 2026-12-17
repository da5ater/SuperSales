import { describe, expect, it } from 'vitest';

import { BUYER_STAGES, SELLER_STAGES } from 'src/fields/person-stages';
import { STAGE_ITEMS, STAGE_REQUIRES, stageMissing, type StageItem, type StagePerson } from 'src/fields/stage-requirements';

const empty: StagePerson = {
  buyerStage: null,
  sellerStage: null,
  phones: null,
  leadSource: null,
  priceWanted: null,
  moneyReadiness: null,
  bookedAt: null,
  viewingMode: null,
  lostReason: null,
  wishCount: 0,
  listingCount: 0,
};

const full: StagePerson = {
  ...empty,
  phones: { primaryPhoneNumber: '1099990001' },
  leadSource: 'FACEBOOK',
  priceWanted: { amountMicros: 2_500_000_000_000 },
  moneyReadiness: 'READY',
  bookedAt: '2026-12-20T10:00:00Z',
  viewingMode: 'IN_PERSON',
  lostReason: 'OTHER',
  wishCount: 1,
  listingCount: 1,
};

const ORDER = STAGE_ITEMS.map(([item]) => item);
const inOrder = (items: StageItem[]) => ORDER.filter((item) => items.includes(item));

describe('stageMissing', () => {
  it.each(BUYER_STAGES.map(([stage]) => stage))('reports exactly what the buyer stage %s requires', (stage) => {
    expect(stageMissing({ ...empty, buyerStage: stage })).toEqual(inOrder([...STAGE_REQUIRES.buyer[stage]]));
    expect(stageMissing({ ...full, buyerStage: stage })).toEqual([]);
  });

  it.each(SELLER_STAGES.map(([stage]) => stage))('reports exactly what the seller stage %s requires', (stage) => {
    expect(stageMissing({ ...empty, sellerStage: stage })).toEqual(inOrder([...STAGE_REQUIRES.seller[stage]]));
    expect(stageMissing({ ...full, sellerStage: stage })).toEqual([]);
  });

  it('asks a qualified buyer with nothing filled for the five basics, in display order', () => {
    expect(stageMissing({ ...empty, buyerStage: 'QUALIFIED' })).toEqual(['PHONE', 'LEAD_SOURCE', 'BUDGET', 'MONEY_READINESS', 'WISH']);
  });

  it('adds the booked time for a booked call and the viewing mode for a viewing', () => {
    expect(stageMissing({ ...full, buyerStage: 'CALL_BOOKED', bookedAt: null })).toEqual(['BOOKED_AT']);
    expect(stageMissing({ ...full, buyerStage: 'VIEWING', viewingMode: null })).toEqual(['VIEWING_MODE']);
    expect(stageMissing({ ...full, sellerStage: 'SHOOT_BOOKED', bookedAt: null })).toEqual(['BOOKED_AT']);
  });

  it('counts a wish and a listing, and a budget only above zero', () => {
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishCount: 0 })).toEqual(['WISH']);
    expect(stageMissing({ ...full, sellerStage: 'LISTED', listingCount: 0 })).toEqual(['LISTING']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', priceWanted: { amountMicros: 0 } })).toEqual(['BUDGET']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', priceWanted: { amountMicros: null } })).toEqual(['BUDGET']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', phones: { primaryPhoneNumber: ' ' } })).toEqual(['PHONE']);
  });

  it('takes the union for a buyer and seller at once, with no duplicates, in display order', () => {
    const both = stageMissing({ ...empty, buyerStage: 'QUALIFIED', sellerStage: 'SHOOT_BOOKED' });
    expect(both).toEqual(['PHONE', 'LEAD_SOURCE', 'BUDGET', 'MONEY_READINESS', 'WISH', 'BOOKED_AT', 'LISTING']);
    expect(new Set(both).size).toBe(both.length);
  });

  it('reports nothing for a person on neither board', () => {
    expect(stageMissing(empty)).toEqual([]);
  });

  it('asks only for the reason when the lead is lost', () => {
    expect(stageMissing({ ...empty, buyerStage: 'LOST' })).toEqual(['LOST_REASON']);
    expect(stageMissing({ ...full, buyerStage: 'LOST', lostReason: null, phones: null })).toEqual(['LOST_REASON']);
  });
});
