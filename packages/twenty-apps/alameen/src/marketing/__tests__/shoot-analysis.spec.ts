import { expect, it } from 'vitest';

import type { Cut, Results } from 'src/marketing/results-contract';
import { type AudienceEvidence, rankShoots, replayShoot, type ShootCandidate, type ShootTest } from 'src/marketing/shoot-analysis';

const window = { startsOn: '2026-10-01', endsOn: '2026-10-30' };
const updatedAt = '2026-11-02T10:00:00Z';
const test: ShootTest = {
  ...window, minimum: 500, audience: 'Downtown', channel: 'FACEBOOK_PAGE', account: 'test-page-268', format: 'REEL',
};
const evidence: AudienceEvidence = {
  matched: true, controlVersion: 'A', variantVersion: 'B', source: 'Synthetic audience export', controlEligible: 1000, variantEligible: 1000,
};
const cut = (version: string, views: number, qualified: number, held: number): Cut => ({
  cutId: version, gaps: [],
  posts: [{
    receipt: {
      version, cutId: version, channel: test.channel, account: test.account, listingId: 'flat', campaignId: 'campaign',
      id: version, mediaRevision: 1, exportId: version, sha256: version, publisher: 'postiz-test',
      acceptedAt: '2026-10-01T08:00:00Z', link: null,
    },
    observation: { ...window, version, updatedAt, metrics: { source: 'Synthetic', views } },
  }],
  paths: Array.from({ length: qualified }, (_, i) => {
    const id = version + i;
    const event = { id, at: '2026-10-01T12:00:00Z' };
    return {
      buyerId: id, name: '', conversationId: id, postId: version, version, credit: 'direct',
      records: {
        enquiries: [{ ...event, entity: 'person' }], replies: [{ ...event, entity: 'person' }],
        qualified: [{ ...event, entity: 'opsEvent' }], held: i < held ? [{ ...event, entity: 'viewing' }] : [],
        closed: version === 'B' && !i && held ? [{ ...event, entity: 'deal', inferred: true }] : [], commission: [],
      },
    };
  }),
});
const report = (): Results => ({
  ...window, updatedAt, listingId: 'flat', revision: 3, immature: false, unknown: 0,
  cuts: [cut('A', 50000, 8, 1), cut('B', 8000, 19, 6)],
});
const flat = (): ShootCandidate => ({
  listingId: 'flat', available: true, ageDays: 20, questions: 4, demand: 2, results: report(),
});

it('picks B for a test on held viewings despite lower reach, but never divides by views', () => {
  const [proposal] = rankShoots([flat()], 60000);
  expect(proposal).toMatchObject({
    best: { version: 'B', views: 8000, qualified: 19, held: 6, closed: 1 },
    other: { version: 'A', views: 50000, qualified: 8, held: 1, closed: 0 }, focus: 'held',
  });
  const missing = replayShoot(report(), test);
  expect(missing.verdict).toBe('inconclusive');
  expect(missing.variantRate).toBeUndefined();
  expect(replayShoot(report(), test, evidence)).toMatchObject({ verdict: 'improve', controlRate: 0.008, variantRate: 0.019 });
});

it('respects the held guardrail and distinguishes a tie from a loss', () => {
  const results = report();
  results.cuts[1] = cut('B', 8000, 19, 0);
  expect(replayShoot(results, test, evidence).verdict).toBe('stop');
  results.cuts[1] = cut('B', 8000, 8, 2);
  expect(replayShoot(results, test, evidence).verdict).toBe('inconclusive');
  results.cuts[1] = cut('B', 8000, 7, 2);
  expect(replayShoot(results, test, evidence).verdict).toBe('stop');
});

it('does not count assisted or duplicated qualifications twice', () => {
  const results = report();
  const paths = results.cuts[1].paths;
  paths.push(paths[0], { ...paths[0], credit: 'assisted', buyerId: 'other' });
  expect(replayShoot(results, test, evidence).variantRate).toBe(0.019);
});

it('keeps missing, immature, unpaired or inconsistent evidence inconclusive', () => {
  const missing = report();
  delete missing.cuts[1].posts[0].observation;
  const mismatched = report();
  mismatched.cuts[0].posts[0].receipt.account = 'another';
  const earlier = report();
  earlier.cuts[1].posts[0].receipt.acceptedAt = '2026-09-01T08:00:00Z';
  const partial = report();
  const observation = partial.cuts[0].posts[0].observation;
  if (observation) observation.updatedAt = '2026-10-25T10:00:00Z';
  const gap = report();
  gap.cuts[0].gaps.push({ step: 'held', id: 'unknown' });
  const cases = [
    missing, mismatched, earlier, partial, gap, { ...report(), immature: true }, { ...report(), unknown: 1 },
    { ...report(), startsOn: '2026-10-02' }, { ...report(), cuts: [] },
  ];
  for (const results of cases) {
    const outcome = replayShoot(results, test, evidence);
    expect(outcome.verdict).toBe('inconclusive');
    expect(outcome.controlRate).toBeUndefined();
  }
  for (const change of [{ source: ' ' }, { controlEligible: 499 }, { variantEligible: 8001 }, { variantVersion: 'A' }]) {
    expect(replayShoot(report(), test, { ...evidence, ...change }).verdict).toBe('inconclusive');
  }
  expect(replayShoot(report(), { ...test, format: 'PHOTO' }, evidence).verdict).toBe('inconclusive');
});

const sample = () => [
  flat(),
  { ...flat(), listingId: 'new', ageDays: 1, results: null },
  { ...flat(), listingId: 'stale', ageDays: 50, results: { ...report(), listingId: 'stale', cuts: [cut('S', 20000, 12, 0)] } },
].map((row) => {
  if (row.results) row.results.cuts[0].posts[0].receipt.listingId = row.listingId;
  return row;
});

it('surfaces a stale listing and a new listing, removes withdrawals and stops at a covered goal', () => {
  const rows = sample();
  expect(rankShoots(rows, 60000).map((row) => [row.listingId, row.focus])).toEqual([
    ['flat', 'held'], ['stale', 'held'], ['new', 'collect'],
  ]);
  expect(rankShoots(rows, 0)).toEqual([]);
  rows[0].available = false;
  expect(rankShoots(rows, null).map((row) => row.listingId)).toEqual(['stale', 'new']);
  expect(rankShoots(rows, null)[0].uncertain).toBe(true);
});

it('compares the rules to a synthetic assistant on anonymous fixtures without calling a provider', () => {
  const cases = sample();
  const expected = [
    { held: 6, focus: 'held' }, { held: null, focus: 'collect' }, { held: 0, focus: 'held' },
  ];
  const rules = (row: ShootCandidate) => {
    const [choice] = rankShoots([row], 60000);
    return { held: choice.best?.held ?? null, focus: choice.focus };
  };
  const simulated = (row: ShootCandidate) => {
    const cuts = row.results?.cuts ?? [];
    const peak = Math.max(...cuts.map((item) => item.paths.filter((path) => path.records.held.length).length));
    return cuts.length ? { held: peak, focus: 'held' } : { held: null, focus: 'collect' };
  };
  const elapsed = { rules: [] as number[], simulated: [] as number[] };
  for (let i = 0; i < 5; i++) {
    for (const mode of ['rules', 'simulated'] as const) {
      const start = performance.now();
      const answers = cases.map(mode === 'rules' ? rules : simulated);
      elapsed[mode].push(performance.now() - start);
      const accurate = answers.filter((answer, index) => answer.held === expected[index].held).length;
      const useful = answers.filter((answer, index) => answer.focus === expected[index].focus).length;
      const unsupported = answers.filter((answer, index) => answer.held !== null && answer.held !== expected[index].held).length;
      expect({ accurate, useful, unsupported }).toEqual({ accurate: 3, useful: 3, unsupported: 0 });
    }
  }
  console.info('Local comparison only. No provider calls or charges. Milliseconds per three cases', elapsed);
});

it('requires distinct assets, matched audiences and directly linked qualifications', () => {
  const results = report();
  expect(replayShoot(results, test, { ...evidence, matched: false }).verdict).toBe('inconclusive');
  results.cuts[1].paths[0].records.qualified[0].inferred = true;
  expect(replayShoot(results, test, evidence).verdict).toBe('inconclusive');
  results.cuts[1].paths[0].records.qualified[0].inferred = false;
  results.cuts[1].posts[0].receipt.sha256 = 'A';
  expect(replayShoot(results, test, evidence).verdict).toBe('inconclusive');
});

it('counts distinct qualified conversations while deduplicating events for one buyer', () => {
  const results = report();
  const paths = results.cuts[1].paths;
  paths[1].buyerId = paths[0].buyerId;
  expect(replayShoot(results, test, evidence).variantRate).toBe(0.019);
  paths[1].records.qualified = paths[0].records.qualified;
  expect(replayShoot(results, test, evidence).variantRate).toBe(0.018);
});

it('compares the observed viewing drop with the office assumption', () => {
  expect(rankShoots([flat()], 60000, 0.3)[0].focus).toBe('qualified');
  expect(rankShoots([flat()], 60000, 0.4)[0].focus).toBe('held');
});
