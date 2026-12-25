import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApi, MAX_ROWS } from 'src/jobs/api';
import { runOffices } from 'src/jobs/office-run';

const NOW = new Date('2026-12-10T12:00:00Z');
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * DAY).toISOString();

type Sighting = { id: string; posterId: string | null; propertyId: string | null; source: string; seenAt: string; deletedAt: string | null; postUrl: { primaryLinkUrl: string | null } };
type Person = { id: string; companyId: string | null; deletedAt: string | null };
type Company = { id: string; listingsSeen: number | null; deletedAt: string | null };

// A fake Twenty behind fetch, holding sightings, people and companies. It reads the filters the office job
// sends, pages reads by MAX_ROWS, and refuses an update of more than MAX_ROWS rows the way the real one does.
let sightings: Sighting[];
let groupPosts: { officeId: string | null; postedAt: string | null; deletedAt: string | null }[];
let people: Map<string, Person>;
let companies: Map<string, Company>;
let updates: { ids: string[]; data: Record<string, unknown> }[];

const matches = (row: Record<string, unknown>, filter: string) => {
  if (row.deletedAt) return false;
  for (const [, field] of filter.matchAll(/(\w+): \{ is: NOT_NULL \}/g)) if (row[field] == null) return false;
  for (const [, field, list] of filter.matchAll(/(\w+): \{ in: (\[[^\]]*\]) \}/g)) if (!JSON.parse(list).includes(row[field])) return false;
  for (const [, field, from] of filter.matchAll(/(\w+): \{ gte: "([^"]+)" \}/g)) if (String(row[field]) < from) return false;
  return true;
};

const twenty = async (_url: string, init: { body: string }) => {
  const { query, variables } = JSON.parse(init.body);
  const reply = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ data }) });
  if (/updateCompanies/.test(query)) {
    if (variables.ids.length > MAX_ROWS) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'too many records' }] }) };
    updates.push({ ids: variables.ids, data: variables.data });
    for (const id of variables.ids) Object.assign(companies.get(id)!, variables.data);
    return reply({ updateCompanies: variables.ids.map((id: string) => ({ id })) });
  }
  const [, plural, filter] = /(\w+)\(first: \d+, after: \$after, filter: (.*)\) \{/s.exec(query)!;
  const table: Record<string, unknown>[] =
    plural === 'sightings' ? sightings : plural === 'groupPosts' ? groupPosts : plural === 'people' ? [...people.values()] : [...companies.values()];
  const found = table.filter((row) => matches(row, filter));
  const from = Number(variables.after ?? 0);
  const page = found.slice(from, from + MAX_ROWS);
  return reply({
    [plural]: { edges: page.map((node) => ({ node })), pageInfo: { hasNextPage: from + MAX_ROWS < found.length, endCursor: String(from + MAX_ROWS) } },
  });
};

beforeEach(() => {
  sightings = [];
  groupPosts = [];
  people = new Map();
  companies = new Map();
  updates = [];
  vi.stubGlobal('fetch', twenty);
});
afterEach(() => vi.unstubAllGlobals());

const company = (id: string, listingsSeen: number | null = null) => companies.set(id, { id, listingsSeen, deletedAt: null });
const person = (id: string, companyId: string | null) => people.set(id, { id, companyId, deletedAt: null });
const posts = (posterId: string, count: number, over: Partial<Sighting> = {}) => {
  for (let i = 0; i < count; i++) {
    sightings.push({ id: `sighting-${sightings.length}`, posterId, propertyId: null, source: 'FACEBOOK_GROUP', seenAt: at(1), deletedAt: null, postUrl: { primaryLinkUrl: null }, ...over });
  }
};
const nightly = () => runOffices(createApi(), { now: NOW });

describe('runOffices', () => {
  it('writes the count of each office, then nothing on the next run', async () => {
    company('office-1');
    company('office-2');
    person('A', 'office-1');
    person('B', 'office-1');
    person('C', 'office-2');
    person('loner', null);
    posts('A', 2);
    posts('B', 1);
    posts('C', 1, { source: 'OUR_DEAL' });
    posts('loner', 4);

    const summary = await nightly();
    expect(summary.written.companies).toBe(1);
    expect([companies.get('office-1')!.listingsSeen, companies.get('office-2')!.listingsSeen]).toEqual([3, null]);

    updates = [];
    expect((await nightly()).written.companies).toBe(0);
    expect(updates).toEqual([]);
  });

  it('moves the count when the only poster moves to another office', async () => {
    company('old');
    company('new');
    person('A', 'old');
    posts('A', 2);
    await nightly();
    expect(companies.get('old')!.listingsSeen).toBe(2);

    person('A', 'new');
    expect((await nightly()).written.companies).toBe(2);
    expect([companies.get('old')!.listingsSeen, companies.get('new')!.listingsSeen]).toEqual([null, 2]);
  });

  it('resets an office whose posts all left the one-year window', async () => {
    company('office', 3);
    person('A', 'office');
    posts('A', 3, { seenAt: at(400) });

    expect((await nightly()).written.companies).toBe(1);
    expect(companies.get('office')!.listingsSeen).toBeNull();
  });

  it('adds the office\'s own group posts in the window to its people\'s, and a post with no office to none', async () => {
    company('office');
    company('quiet', 5);
    person('A', 'office');
    posts('A', 2);
    groupPosts.push(
      { officeId: 'office', postedAt: at(3), deletedAt: null },
      { officeId: 'office', postedAt: at(30), deletedAt: null },
      { officeId: 'office', postedAt: at(400), deletedAt: null },
      { officeId: null, postedAt: at(1), deletedAt: null },
    );

    const summary = await nightly();
    expect(summary.read.groupPosts).toBe(2);
    expect([companies.get('office')!.listingsSeen, companies.get('quiet')!.listingsSeen]).toEqual([4, null]);
    expect((await nightly()).written.companies).toBe(0);
  });

  it('counts an office that has only group posts', async () => {
    company('broker');
    groupPosts.push({ officeId: 'broker', postedAt: at(1), deletedAt: null });
    expect((await nightly()).written.companies).toBe(1);
    expect(companies.get('broker')!.listingsSeen).toBe(1);
  });

  it('writes 250 offices with one value in two updates of at most 200', async () => {
    for (let i = 0; i < 250; i++) {
      company(`office-${i}`);
      person(`poster-${i}`, `office-${i}`);
      posts(`poster-${i}`, 2);
    }

    expect((await nightly()).written.companies).toBe(250);
    expect(updates.map((update) => update.ids.length)).toEqual([200, 50]);
    expect([...companies.values()].every((office) => office.listingsSeen === 2)).toBe(true);
  });
});
