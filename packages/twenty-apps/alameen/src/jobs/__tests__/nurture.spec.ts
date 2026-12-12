import { describe, expect, it } from 'vitest';

import { nurtureDays, nurtureGroupOf, planNurture, type NurtureFacts, type NurturePerson } from 'src/jobs/nurture';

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
const plan = (people: NurturePerson[], f: NurtureFacts = facts(), days = 30) => Object.fromEntries(planNurture(people, f, days, now).map((c) => [c.id, c.value]));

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

describe('planNurture', () => {
  it('should date an owner never contacted from the day they were added', () => {
    expect(plan([person('o')], facts({ ownerIds: new Set(['o']) }))).toEqual({
      o: { nurtureGroup: 'OWNER', lastContactAt: null, nurtureDueAt: ago(70).toISOString() },
    });
  });

  it('should count answered calls, questions and agreed deals as contact, and skip unanswered calls', () => {
    const f = facts({
      ownerIds: new Set(['o']),
      calls: [
        { personId: 'o', calledAt: ago(40), outcome: null },
        { personId: 'o', calledAt: ago(5), outcome: 'NO_ANSWER' },
      ],
      questions: [{ askedById: 'o', askedAt: ago(35) }],
      deals: [{ buyerId: 'c', sellerId: 'o', stage: 'CLOSED', agreedAt: ago(20) }],
    });
    expect(plan([person('o'), person('c')], f)).toEqual({
      o: { nurtureGroup: 'PAST_CLIENT', lastContactAt: ago(20).toISOString(), nurtureDueAt: ago(-10).toISOString() },
      c: { nurtureGroup: 'PAST_CLIENT', lastContactAt: ago(20).toISOString(), nurtureDueAt: ago(-10).toISOString() },
    });
  });

  it('should keep an open deal as contact but not as a past client', () => {
    const f = facts({ deals: [{ buyerId: 'b', sellerId: null, stage: 'AGREED', agreedAt: ago(3) }] });
    expect(plan([person('b')], f)).toEqual({});
  });

  it('should ignore contact after now', () => {
    const f = facts({ ownerIds: new Set(['o']), calls: [{ personId: 'o', calledAt: ago(-1), outcome: 'ANSWERED' }] });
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
