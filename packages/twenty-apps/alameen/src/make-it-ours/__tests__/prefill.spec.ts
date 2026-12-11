import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import makeItOurs from 'src/logic-functions/make-it-ours.post-install';
import {
  PREFILL,
  PREFILL_MAX_AGE_MS,
  PREFILL_WORKFLOW,
  type PrefillCandidate,
  type PrefillPlural,
  untouchedPrefill,
} from 'src/make-it-ours/prefill';

// The hook's I/O, faked: the API answers each object's read from `rows` and records every delete, and the
// metadata side has nothing to change.
const api = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  deletes: [] as { mutation: string; ids: string[] }[],
}));
vi.mock('src/jobs/api', () => ({
  createApi: () => ({
    readAll: async (plural: string) => api.rows[plural] ?? [],
    gql: async (query: string, variables: { ids: string[] }) => {
      const mutation = /delete\w+/.exec(query)![0];
      api.deletes.push({ mutation, ids: variables.ids });
      return { [mutation]: variables.ids.map((id) => ({ id })) };
    },
    calls: () => 0,
  }),
}));
vi.mock('src/make-it-ours/metadata', () => ({
  readSnapshot: async () => ({ objects: [], widgets: [], menu: [] }),
  applyWrite: async () => undefined,
}));
vi.mock('src/make-it-ours/plan', () => ({ plan: () => [] }));

const PREFILL_DIR = join(__dirname, '../../../../../twenty-server/src/engine/workspace-manager/standard-objects-prefill-data/utils');
const SOURCE: Record<PrefillPlural, string> = {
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

  it("names the sample workflow's id as Twenty's workflow prefill writes it", () => {
    expect(readFileSync(join(PREFILL_DIR, 'prefill-workflows.util.ts'), 'utf8')).toContain(`'${PREFILL_WORKFLOW}'`);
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

describe('make-it-ours on an upgrade', () => {
  const [airbnb, anthropic, stripe, figma] = PREFILL.companies;
  const [person] = PREFILL.people;
  // The hook dates the samples against the real clock.
  const young = (id: string, created = 'SYSTEM', updated = 'SYSTEM') => ({ ...record(id, created, updated), createdAt: new Date(Date.now() - 60_000).toISOString() });
  const old = (id: string) => ({ ...young(id), createdAt: new Date(Date.now() - PREFILL_MAX_AGE_MS - 60_000).toISOString() });
  const upgrade = (dryRun?: boolean) =>
    makeItOurs.config.handler({ previousVersion: '0.13.13', newVersion: '0.13.14', dryRun } as Parameters<typeof makeItOurs.config.handler>[0]) as Promise<
      Record<string, unknown>
    >;

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    api.rows = {};
    api.deletes = [];
  });

  it("trashes a young workspace's untouched samples, not only on the first install", async () => {
    api.rows = { companies: [young(airbnb)], people: [young(person)] };
    const summary = await upgrade();
    expect(api.deletes).toEqual([
      { mutation: 'deleteCompanies', ids: [airbnb] },
      { mutation: 'deletePeople', ids: [person] },
    ]);
    expect(summary.prefillRemoved).toEqual({ companies: 1, people: 1 });
  });

  it('keeps samples a person restored (old), edited or made, and writes nothing', async () => {
    api.rows = { companies: [old(airbnb), young(anthropic, 'SYSTEM', 'MANUAL'), young(stripe, 'MANUAL', 'MANUAL'), old(figma)] };
    const summary = await upgrade();
    expect(api.deletes).toEqual([]);
    expect(summary.prefillRemoved).toEqual({});
  });

  it('a dry run counts the samples and deletes none', async () => {
    api.rows = { companies: [young(airbnb)] };
    const summary = await upgrade(true);
    expect(api.deletes).toEqual([]);
    expect(summary.prefillPlanned).toEqual({ companies: 1 });
  });
});
