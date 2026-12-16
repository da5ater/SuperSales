import { describe, expect, it } from 'vitest';

import { BUYER_STAGES, SELLER_STAGES } from 'src/fields/person-stages';
import { closeRate, countsFromData, countsQuery, endToEndRate, funnelRates, stepRates } from 'src/jobs/funnel-rates';

describe('stepRates', () => {
  it('has one step per consecutive pair of stages, never the lost one', () => {
    const steps = stepRates(SELLER_STAGES, {});
    expect(steps.map((step) => `${step.from}>${step.to}`)).toEqual(['STARTED>QUALIFIED', 'QUALIFIED>CALL', 'CALL>SHOOT_BOOKED', 'SHOOT_BOOKED>LISTED']);
    expect(steps[0]).toMatchObject({ fromLabel: 'اتواصل', toLabel: 'مؤهل' });
  });

  it('has no rate for a step nobody reached', () => {
    for (const step of stepRates(BUYER_STAGES, {})) expect(step).toMatchObject({ reached: 0, advanced: 0, rate: null });
  });

  it('counts a person at a later stage as having reached every earlier one', () => {
    const steps = stepRates(SELLER_STAGES, { STARTED: 4, QUALIFIED: 3, CALL: 2, SHOOT_BOOKED: 0, LISTED: 1 });
    expect(steps.map((step) => [step.reached, step.advanced, step.rate])).toEqual([
      [10, 6, 0.6],
      [6, 3, 0.5],
      [3, 1, 1 / 3],
      [1, 1, 1],
    ]);
  });

  it('lets lost people lower only the first step', () => {
    const without = stepRates(SELLER_STAGES, { STARTED: 2, QUALIFIED: 2 });
    const withLost = stepRates(SELLER_STAGES, { STARTED: 2, QUALIFIED: 2, LOST: 6 });
    expect(withLost[0]).toMatchObject({ reached: 10, advanced: 2, rate: 0.2 });
    expect(withLost.slice(1)).toEqual(without.slice(1));
  });

  it('never reaches more people at a later step than an earlier one', () => {
    const counts = { STARTED: 5, QUALIFIED: 0, CALL_BOOKED: 7, CALL: 1, FEE_AGREED: 0, VIEWING: 3, DEAL: 2, LOST: 9 };
    const steps = stepRates(BUYER_STAGES, counts);
    steps.forEach((step, index) => {
      expect(step.advanced).toBeLessThanOrEqual(step.reached);
      if (index > 0) expect(step.reached).toBe(steps[index - 1].advanced);
    });
  });
});

describe('endToEndRate', () => {
  it('is the share of everyone who started that reached the last stage', () => {
    expect(endToEndRate(SELLER_STAGES, { STARTED: 3, LISTED: 1, LOST: 4 })).toMatchObject({ from: 'STARTED', to: 'LISTED', reached: 8, advanced: 1, rate: 1 / 8 });
  });

  it('has no rate when nobody started', () => {
    expect(endToEndRate(BUYER_STAGES, {})?.rate).toBeNull();
  });
});

describe('closeRate', () => {
  it('shares the booked calls among the ones that were decided', () => {
    expect(closeRate({ BOOKED: 4, NOT_INTERESTED: 6, NO_ANSWER: 50 })).toEqual({ won: 4, lost: 6, decided: 10, rate: 0.4, significant: false });
  });

  it('has no rate before any call was decided', () => {
    expect(closeRate({ NO_ANSWER: 3 })).toMatchObject({ decided: 0, rate: null, significant: false });
  });

  it('is significant from 30 decided calls', () => {
    expect(closeRate({ BOOKED: 10, NOT_INTERESTED: 19 }).significant).toBe(false);
    expect(closeRate({ BOOKED: 10, NOT_INTERESTED: 20 }).significant).toBe(true);
  });
});

describe('counts request', () => {
  it('asks each stage of both sides and both outcomes under an alias that names it', () => {
    const query = countsQuery(SELLER_STAGES, BUYER_STAGES);
    expect(query).toContain('b_STARTED: people(filter: { buyerStage: { eq: STARTED } }) { totalCount }');
    expect(query).toContain('s_LOST: people(filter: { sellerStage: { eq: LOST } }) { totalCount }');
    expect(query).toContain('c_BOOKED: calls(filter: { outcome: { eq: BOOKED } }) { totalCount }');
    expect(query.match(/totalCount/g)).toHaveLength(SELLER_STAGES.length + BUYER_STAGES.length + 2);
  });

  it('reads each answer back by its alias, even for a key with an underscore', () => {
    expect(countsFromData({ b_CALL_BOOKED: { totalCount: 2 }, s_STARTED: { totalCount: 5 }, c_NOT_INTERESTED: { totalCount: 1 } })).toEqual({
      buyer: { CALL_BOOKED: 2 },
      seller: { STARTED: 5 },
      outcome: { NOT_INTERESTED: 1 },
    });
  });

  it('builds the rates of both sides and the close rate from one answer', () => {
    const rates = funnelRates(BUYER_STAGES, SELLER_STAGES, countsFromData({ b_STARTED: { totalCount: 1 }, b_DEAL: { totalCount: 1 }, c_BOOKED: { totalCount: 1 } }));
    expect(rates.buyer[0]).toMatchObject({ reached: 2, advanced: 1 });
    expect(rates.seller[0].rate).toBeNull();
    expect(rates.close).toMatchObject({ won: 1, rate: 1 });
  });
});
