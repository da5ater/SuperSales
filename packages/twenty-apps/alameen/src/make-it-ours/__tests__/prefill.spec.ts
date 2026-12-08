import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PREFILL, PREFILL_MAX_AGE_MS, type PrefillCandidate, type PrefillPlural, removesPrefill, untouchedPrefill } from 'src/make-it-ours/prefill';

const PREFILL_DIR = join(__dirname, '../../../../../twenty-server/src/engine/workspace-manager/standard-objects-prefill-data/utils');
const SOURCE: Record<PrefillPlural, string> = {
  workflows: 'prefill-workflows.util.ts',
  companies: 'prefill-companies.util.ts',
  people: 'prefill-people.util.ts',
  opportunities: 'prefill-opportunities.util.ts',
  dashboards: 'prefill-dashboards.util.ts',
};

const now = new Date('2026-12-08T10:00:00Z');
const record = (id: string, created = 'SYSTEM', updated = 'SYSTEM', ageMs = 30_000): PrefillCandidate => ({
  id,
  createdAt: new Date(now.getTime() - ageMs).toISOString(),
  createdBy: { source: created },
  updatedBy: { source: updated },
});

describe('PREFILL', () => {
  it.each(Object.keys(SOURCE) as PrefillPlural[])("names only ids Twenty's %s prefill writes", (plural) => {
    const source = readFileSync(join(PREFILL_DIR, SOURCE[plural]), 'utf8');
    for (const id of PREFILL[plural]) expect(source).toContain(`'${id}'`);
  });
});

describe('untouchedPrefill', () => {
  const [airbnb, anthropic] = PREFILL.companies;

  it("picks the samples nobody touched since Twenty's prefill wrote them", () => {
    expect(untouchedPrefill('companies', [record(airbnb), record(anthropic)], now)).toEqual([airbnb, anthropic]);
  });

  it('keeps a dev-seed record made by SYSTEM, whatever its id', () => {
    // 3Pillar Global, an Apple dev-seed company (company-data-seeds.constant.ts): SYSTEM-made too, so the source alone is no marker.
    expect(untouchedPrefill('companies', [record('20202020-a314-4f96-90c9-63274bf59a58')], now)).toEqual([]);
  });

  it('keeps a sample a person edited or made', () => {
    expect(untouchedPrefill('companies', [record(airbnb, 'SYSTEM', 'MANUAL'), record(anthropic, 'MANUAL')], now)).toEqual([]);
  });

  it("matches an id only against its own object's samples", () => {
    expect(untouchedPrefill('people', [record(airbnb)], now)).toEqual([]);
  });

  it('keeps a sample older than the workspace creation: an app installed later, or a sample restored from the trash', () => {
    expect(untouchedPrefill('companies', [record(airbnb, 'SYSTEM', 'SYSTEM', PREFILL_MAX_AGE_MS)], now)).toEqual([]);
  });
});

describe('removesPrefill', () => {
  it('only on the first install, never on an upgrade', () => {
    expect(removesPrefill({})).toBe(true);
    expect(removesPrefill({ previousVersion: '0.13.9' })).toBe(false);
  });
});
