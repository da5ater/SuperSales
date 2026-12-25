import { describe, expect, it } from 'vitest';

import { nurtureDays, nurtureGroupOf, calculateNurture, type NurtureFacts, type NurturePerson } from 'src/jobs/nurture';

const DAY = 86_400_000;
const now = new Date('2026-12-12T08:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * DAY);

const person = (id: string, over: Partial<NurturePerson> = {}): NurturePerson => ({
  id,
  createdAt: ago(100),
  buyerStage: null,
  sellerStage: null,
  brokerStatus: null,
  lostReason: null,
  nurtureGroup: null,
  lastContactAt: null,
  nurtureDueAt: null,
  ...over,
});
const facts = (over: Partial<NurtureFacts> = {}): NurtureFacts => ({ ownerIds: new Set(), deals: [], calls: [], questions: [], ...over });
const plan = (people: NurturePerson[], f: NurtureFacts = facts(), days = 30) => Object.fromEntries(calculateNurture(people, f, days, now).changes.map((c) => [c.id, c.value]));

describe('nurtureDays', () => {
  it('should read a whole number from 1 to 365 and fall back to 30 otherwise', () => {
    expect(nurtureDays('45')).toBe(45);
    expect(nurtureDays(' 7 ')).toBe(7);
    for (const raw of [undefined, '', '0', '-3', '2.5', 'شهر', '400']) expect(nurtureDays(raw)).toBe(30);
  });
});

describe('nurtureGroupOf', () => {
  it('should make a closed deal or a buyer at DEAL a past client, ahead of owner', () => {
    expect(nurtureGroupOf(person('a'), true, true)).toBe('PAST_CLIENT');
    expect(nurtureGroupOf(person('a', { buyerStage: 'DEAL' }), false, false)).toBe('PAST_CLIENT');
  });

  it('should make a listing owner or any seller lead an owner', () => {
    expect(nurtureGroupOf(person('a'), true, false)).toBe('OWNER');
    expect(nurtureGroupOf(person('a', { sellerStage: 'LOST' }), false, false)).toBe('OWNER');
  });

  it('should leave out brokers, our realtors, spam and plain buyers', () => {
    expect(nurtureGroupOf(person('a', { brokerStatus: 'BROKER' }), true, true)).toBeNull();
    expect(nurtureGroupOf(person('a', { brokerStatus: 'OUR_REALTOR' }), true, false)).toBeNull();
    expect(nurtureGroupOf(person('a', { sellerStage: 'LOST', lostReason: 'SPAM' }), false, false)).toBeNull();
    expect(nurtureGroupOf(person('a', { buyerStage: 'VIEWING' }), false, false)).toBeNull();
  });
});

describe('calculateNurture', () => {
  it('keeps one dated source through missing, failed and answered calls', () => {
    const owner = person('sami', { sellerStage: 'LOST' });
    const calls = [null, 'WRONG_NUMBER', 'NO_ANSWER', 'OTHER'].map((outcome, index) =>
      ({ personId: owner.id, id: String(index), calledAt: ago(index), outcome }));
    const explain = () => calculateNurture([owner], facts({ calls }), 30, now).followUps[0];
    expect(explain()).toMatchObject({
      group: 'OWNER', dueAt: ago(70).toISOString(), elapsed: 100, due: true,
      source: { kind: 'person', id: owner.id, at: ago(100).toISOString() },
    });
    calls.push({ id: 'spoke', personId: owner.id, calledAt: ago(2), outcome: 'SPOKE' });
    expect(explain()).toMatchObject({
      dueAt: ago(-28).toISOString(), elapsed: 2, due: false,
      source: { kind: 'call', id: 'spoke', at: ago(2).toISOString() },
    });
  });

  it('explains the exact due instant using a newer question over a closed deal', () => {
    const f = facts({
      questions: [{ id: 'q', askedById: 'buyer', askedAt: ago(7) }],
      deals: [{ id: 'd', buyerId: 'buyer', sellerId: 'seller', stage: 'CLOSED', agreedAt: ago(10) }],
    });
    const { followUps } = calculateNurture([person('buyer'), person('seller')], f, 7, now);
    expect(followUps[0]).toMatchObject({ due: true, group: 'PAST_CLIENT', dueAt: now.toISOString(), source: { kind: 'listingQuestion', id: 'q' } });
    expect(followUps[1]).toMatchObject({ elapsed: 10, source: { kind: 'deal', id: 'd' } });
  });

  it('should date an owner never contacted from the day they were added', () => {
    expect(plan([person('o')], facts({ ownerIds: new Set(['o']) }))).toEqual({
      o: { nurtureGroup: 'OWNER', lastContactAt: null, nurtureDueAt: ago(70).toISOString() },
    });
  });

  it('should count answered calls, questions and agreed deals as contact, and skip unanswered calls', () => {
    const f = facts({
      ownerIds: new Set(['o']),
      calls: [
        { id: 'call', personId: 'o', calledAt: ago(40), outcome: null },
        { id: 'call', personId: 'o', calledAt: ago(5), outcome: 'NO_ANSWER' },
      ],
      questions: [{ id: 'question', askedById: 'o', askedAt: ago(35) }],
      deals: [{ id: 'deal', buyerId: 'c', sellerId: 'o', stage: 'CLOSED', agreedAt: ago(20) }],
    });
    expect(plan([person('o'), person('c')], f)).toEqual({
      o: { nurtureGroup: 'PAST_CLIENT', lastContactAt: ago(20).toISOString(), nurtureDueAt: ago(-10).toISOString() },
      c: { nurtureGroup: 'PAST_CLIENT', lastContactAt: ago(20).toISOString(), nurtureDueAt: ago(-10).toISOString() },
    });
  });

  it('should keep an open deal as contact but not as a past client', () => {
    const f = facts({ deals: [{ id: 'deal', buyerId: 'b', sellerId: null, stage: 'AGREED', agreedAt: ago(3) }] });
    expect(plan([person('b')], f)).toEqual({});
  });

  it('should ignore contact after now', () => {
    const f = facts({ ownerIds: new Set(['o']), calls: [{ id: 'call', personId: 'o', calledAt: ago(-1), outcome: 'SPOKE' }] });
    expect(plan([person('o')], f).o.lastContactAt).toBeNull();
  });

  it('should write nothing for a row that already holds its values', () => {
    const held = person('o', { nurtureGroup: 'OWNER', lastContactAt: null, nurtureDueAt: ago(70) });
    expect(plan([held], facts({ ownerIds: new Set(['o']) }))).toEqual({});
  });

  it('should clear a person who left both groups', () => {
    const left = person('x', { brokerStatus: 'BROKER', nurtureGroup: 'OWNER', lastContactAt: ago(10), nurtureDueAt: ago(-20) });
    expect(plan([left], facts({ ownerIds: new Set(['x']) }))).toEqual({ x: { nurtureGroup: null, lastContactAt: null, nurtureDueAt: null } });
  });

  it('should move every due date when NURTURE_DAYS changes', () => {
    const held = person('o', { nurtureGroup: 'OWNER', lastContactAt: null, nurtureDueAt: ago(70) });
    expect(plan([held], facts({ ownerIds: new Set(['o']) }), 60)).toEqual({ o: { nurtureGroup: 'OWNER', lastContactAt: null, nurtureDueAt: ago(40).toISOString() } });
  });
});
