import { describe, expect, it } from 'vitest';

import { cairoMonth, monthlyTarget, monthlyTargetReport } from 'src/jobs/monthly-target';
import { type ReelCohort, releaseDefaults, releasePlan } from 'src/jobs/release-plan';

const report = (goal = '60000', day = '06') => monthlyTargetReport({
  ...monthlyTarget(goal), targetInvalid: false,
  month: cairoMonth(new Date('2027-02-' + day + 'T12:00:00Z')),
  payments: [], deals: [], todayOutcomes: {}, monthOutcomes: {},
});
const month = report();
const inputs = { ...releaseDefaults(month), qualified: '2', viewers: '500', yield: '3' };
const cohort: ReelCohort = {
  source: 'Reel A', start: '2027-01-01', end: '2027-01-24', through: '2027-02-01',
  viewers: '5000', qualified: '100', held: '30', deals: '3', releases: '10',
};
const actions = { deals: 2, held: 20, qualified: 67, viewers: 3334, releases: 7, shoots: 3 };

describe('Downtown flat · monthly release plan', () => {
  it('uses the office gap and sales defaults without borrowing the outreach conversion', () => {
    expect(releasePlan(month, releaseDefaults(month))).toMatchObject({ status: 'assumption', stage: 'qualified', marketing: 60_000 });
    expect(releasePlan(month, inputs)).toMatchObject({
      status: 'ready', actions, calendar: {
        deadline: 21, weeks: [{ start: 6, end: 12, shoots: [6, 7, 8], releases: [6, 7, 8, 9, 10, 11, 12] }],
        missingReleases: 0, missingShoots: 0,
      },
    });
  });

  it('rounds actions once and revises the calendar before accepting', () => {
    const draft = { ...inputs, viewers: '٣٣٣٫٤' };
    expect(releasePlan(month, draft)).toMatchObject({
      actions: { ...actions, releases: 10, shoots: 4 },
      calendar: { weeks: [{ shoots: [6, 7, 8] }, { shoots: [13], releases: [13, 14, 15] }] },
    });
    expect(releasePlan(report('30001'), inputs)).toMatchObject({ actions: { deals: 2, held: 11, qualified: 34, releases: 4, shoots: 2 } });
    expect(releasePlan(month, inputs)).toMatchObject({ actions });
  });

  it('deducts pipeline and other sources only from the remaining gap in the office unit', () => {
    const actual = monthlyTargetReport({
      target: 100_000, targetInvalid: false,
      month: cairoMonth(new Date('2027-02-06T12:00:00Z')),
      payments: [{ paidAt: '2027-02-04', amount: 10_000 }], deals: [], todayOutcomes: {}, monthOutcomes: {},
    });
    const draft = { ...inputs, pipeline: '10,000', other: '٢٠٬٠٠٠' };
    expect(releasePlan(actual, draft)).toMatchObject({ marketing: 60_000, actions });
    expect(releasePlan(report('deals:5'), { ...inputs, commission: '', pipeline: '1', other: '2' }))
      .toMatchObject({ marketing: 2, actions });
    expect(releasePlan(report('deals:5'), { ...inputs, pipeline: '1.5' }).status).toBe('gap');
    expect(releasePlan(report(''), inputs).status).toBe('gap');
    expect(releasePlan({ ...month, worksheet: { ...month.worksheet, gap: null } }, inputs).status).toBe('gap');
  });

  it('does not create a phantom shoot from fractional EGP or reduce large exact counts', () => {
    const paid = monthlyTargetReport({
      target: 60_000, targetInvalid: false, month: cairoMonth(new Date('2027-02-06T12:00:00Z')),
      payments: [{ paidAt: '2027-02-02', amount: 57_999.99 }], deals: [], todayOutcomes: {}, monthOutcomes: {},
    });
    expect(releasePlan(paid, { ...inputs, pipeline: '2000.01' })).toMatchObject({ status: 'covered' });
    expect(releasePlan(paid, { ...inputs, pipeline: '2000' })).toMatchObject({ actions: { shoots: 1 } });
    expect(releasePlan(month, { ...inputs, pipeline: '59999.99', other: '0.01' })).toMatchObject({ status: 'covered' });
    expect(releasePlan(month, { ...inputs, held: '100', qualified: '0.000000000001', viewers: '1' }))
      .toMatchObject({ actions: { viewers: 2_000_000_000_000_000 } });
  });

  it('needs no rates for a met or fully assigned goal', () => {
    for (const gap of [0, 59_999]) {
      const input = { ...releaseDefaults(month), other: '60000' };
      expect(releasePlan({ ...month, worksheet: { ...month.worksheet, gap } }, input, { ...cohort, deals: '0' }))
        .toMatchObject({ status: 'covered', marketing: 0, actions: { shoots: 0, releases: 0 } });
    }
  });

  it('prefers mature measured ratios and blocks zero even when explicit assumptions are present', () => {
    expect(releasePlan(month, { ...inputs, close: '100', viewers: '', qualified: '1' }, cohort))
      .toMatchObject({ actions, evidence: { state: 'mature', rates: { close: { advanced: 3, reached: 30 } } } });
    const zero = { ...cohort, deals: '0' };
    expect(releasePlan(month, inputs, zero)).toMatchObject({ status: 'zero', stage: 'close' });
    expect(releasePlan(month, inputs, { ...zero, held: '0' })).toMatchObject({ status: 'zero', stage: 'held' });
    expect(releasePlan(month, inputs, { ...zero, held: '0', qualified: '0' })).toMatchObject({ status: 'zero', stage: 'qualified' });
    expect(releasePlan(month, inputs, { ...zero, held: '0', qualified: '0', viewers: '0' }))
      .toMatchObject({ status: 'zero', stage: 'viewers' });
    expect(releasePlan(month, inputs, { ...zero, through: '2027-01-30' })).toMatchObject({ actions, evidence: { state: 'immature' } });
  });

  it('keeps missing stages editable while using measured pairs and blocking measured zero', () => {
    const partial = { ...cohort, qualified: '', held: '', deals: '' };
    expect(releasePlan(month, { ...inputs, viewers: '' }, partial)).toMatchObject({ actions });
    expect(releasePlan(month, { ...inputs, qualified: '' }, partial)).toMatchObject({ status: 'assumption', stage: 'qualified' });
    expect(releasePlan(month, inputs, { ...partial, qualified: '0' })).toMatchObject({ status: 'zero', stage: 'qualified' });
  });

  it('uses spare shoot capacity before the week turns over', () => {
    const plan = releasePlan(report('60000', '11'), { ...inputs, yield: '2', viewers: '420', capacity: '2' });
    expect(plan).toMatchObject({ actions: { releases: 8, shoots: 4 }, calendar: { missingReleases: 0, missingShoots: 0 } });
  });

  it('rejects missing sources, impossible funnels, future dates and malformed values', () => {
    for (const patch of [{ start: '2027-02-29' }, { end: '2026-12-31' }, { through: '2027-02-07' },
      { releases: '0' }, { source: ' ' }, { qualified: '4.5' }, { deals: '31' }]) {
      expect(releasePlan(month, inputs, { ...cohort, ...patch }).status).toBe('cohort');
    }
    for (const patch of [{ close: '' }, { viewers: '-4' }, { qualified: '101' }, { yield: '2.5' }, { commission: '0' },
      { lag: '-1' }, { capacity: '8' }, { pipeline: '1,1' }, { other: '1e5' }, { held: '0.00000000000000001' }]) {
      expect(releasePlan(month, { ...inputs, ...patch }).status).not.toBe('ready');
    }
  });

  it('keeps leftover cuts across weeks and exposes unscheduled work after reserving time to close', () => {
    expect(releasePlan(report('60000', '12'), { ...inputs, capacity: '1' })).toMatchObject({
      calendar: {
        weeks: [
          { shoots: [12], releases: [12] }, { shoots: [13], releases: [13, 14, 15, 16, 17] },
          { shoots: [20], releases: [20] },
        ],
      },
    });
    expect(releasePlan(report('60000', '20'), inputs)).toMatchObject({
      calendar: { missingReleases: 5, missingShoots: 2, weeks: [{ releases: [20, 21], shoots: [20] }] },
    });
    expect(releasePlan(report('60000', '28'), inputs)).toMatchObject({
      calendar: { missingReleases: 7, missingShoots: 3, weeks: [] },
    });
    expect(releasePlan(month, { ...inputs, capacity: '0' })).toMatchObject({
      calendar: { missingReleases: 7, missingShoots: 3 },
    });
  });
});
