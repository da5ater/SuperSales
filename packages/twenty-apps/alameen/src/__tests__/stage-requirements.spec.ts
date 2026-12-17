import { describe, expect, it } from 'vitest';

import { BUYER_STAGES, SELLER_STAGES } from 'src/fields/person-stages';
import { STAGE_ITEMS, STAGE_REQUIRES, stageMissing, type StageItem, type StagePerson } from 'src/fields/stage-requirements';

const empty: StagePerson = {
  buyerStage: null,
  sellerStage: null,
  phones: null,
  leadSource: null,
  moneyReadiness: null,
  bookedAt: null,
  viewingMode: null,
  lostReason: null,
  wishes: [],
  listingCount: 0,
};

const full: StagePerson = {
  ...empty,
  phones: { primaryPhoneNumber: '1099990001' },
  leadSource: 'FACEBOOK',
  moneyReadiness: 'READY',
  bookedAt: '2026-12-20T10:00:00Z',
  viewingMode: 'IN_PERSON',
  lostReason: 'OTHER',
  wishes: [{ status: 'ACTIVE', budgetMax: { amountMicros: 2_500_000_000_000 } }],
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

  it('counts a listing, and a phone only when it has digits', () => {
    expect(stageMissing({ ...full, sellerStage: 'LISTED', listingCount: 0 })).toEqual(['LISTING']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', phones: { primaryPhoneNumber: ' ' } })).toEqual(['PHONE']);
  });

  it('counts a wish while it is active or paused, and not once found or dropped', () => {
    const wish = (status: string) => [{ status, budgetMax: { amountMicros: 1_000_000 } }];
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishes: [] })).toEqual(['BUDGET', 'WISH']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishes: wish('PAUSED') })).toEqual(['BUDGET']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishes: wish('FOUND') })).toEqual(['BUDGET', 'WISH']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishes: wish('DROPPED') })).toEqual(['BUDGET', 'WISH']);
  });

  it('reads the budget from an active wish with a budget above zero, never from priceWanted', () => {
    const active = (amountMicros: number | null) => [{ status: 'ACTIVE', budgetMax: { amountMicros } }];
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishes: active(0) })).toEqual(['BUDGET']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishes: active(null) })).toEqual(['BUDGET']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishes: [{ status: 'ACTIVE', budgetMax: null }] })).toEqual(['BUDGET']);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishes: [...active(0), ...active(5_000_000)] })).toEqual([]);
    expect(stageMissing({ ...full, buyerStage: 'QUALIFIED', wishes: [{ status: 'DROPPED', budgetMax: { amountMicros: 5_000_000 } }] })).toEqual(['BUDGET', 'WISH']);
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
