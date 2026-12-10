import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApi, MAX_ROWS } from 'src/jobs/api';
import { runBrokers } from 'src/jobs/broker-run';

const NOW = new Date('2026-12-10T12:00:00Z');
const at = (msAgo: number) => new Date(NOW.getTime() - msAgo).toISOString();
const DAY = 86_400_000;

type Sighting = {
  posterId: string | null;
  propertyId: string | null;
  source: string;
  seenAt: string;
  updatedAt: string;
  deletedAt: string | null;
  postUrl: { primaryLinkUrl: string | null };
};
type Person = { id: string; brokerStatus: string | null; postsSeen: number | null; propertiesSeen: number | null; groupsSeen: number | null; brokerLikelihood: string | null };

// A fake Twenty behind fetch, holding sightings and people. It reads the filters the broker jobs send, pages
// reads by MAX_ROWS, and refuses an update of more than MAX_ROWS rows the way the real one does.
let sightings: Sighting[];
let people: Map<string, Person>;
let updates: { ids: string[]; data: Record<string, unknown> }[];

const matches = (row: Record<string, unknown>, filter: string) => {
  if (!filter.includes('deletedAt: { is: NOT_NULL }') && row.deletedAt) return false;
  for (const [, field] of filter.matchAll(/(\w+): \{ is: NOT_NULL \}/g)) if (field !== 'deletedAt' && row[field] == null) return false;
  for (const [, field, list] of filter.matchAll(/(\w+): \{ in: (\[[^\]]*\]) \}/g)) if (!JSON.parse(list).includes(row[field])) return false;
  for (const [, field, from] of filter.matchAll(/(\w+): \{ gte: "([^"]+)" \}/g)) if (String(row[field]) < from) return false;
  return true;
};

const twenty = async (_url: string, init: { body: string }) => {
  const { query, variables } = JSON.parse(init.body);
  const reply = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ data }) });
  const update = /updatePeople/.test(query);
  if (update) {
    if (variables.ids.length > MAX_ROWS) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'too many records' }] }) };
    updates.push({ ids: variables.ids, data: variables.data });
    for (const id of variables.ids) Object.assign(people.get(id)!, variables.data);
    return reply({ updatePeople: variables.ids.map((id: string) => ({ id })) });
  }
  const [, plural, filter] = /(\w+)\(first: \d+, after: \$after, filter: (.*)\) \{/s.exec(query)!;
  const table: Record<string, unknown>[] = plural === 'sightings' ? sightings : [...people.values()];
  const found = table.filter((row) => matches(row, filter));
  const from = Number(variables.after ?? 0);
  const page = found.slice(from, from + MAX_ROWS);
  return reply({
    [plural]: { edges: page.map((node) => ({ node })), pageInfo: { hasNextPage: from + MAX_ROWS < found.length, endCursor: String(from + MAX_ROWS) } },
  });
};

beforeEach(() => {
  sightings = [];
  people = new Map();
  updates = [];
  vi.stubGlobal('fetch', twenty);
});
afterEach(() => vi.unstubAllGlobals());

const person = (id: string, over: Partial<Person> = {}) =>
  people.set(id, { id, brokerStatus: null, postsSeen: null, propertiesSeen: null, groupsSeen: null, brokerLikelihood: null, ...over });
// `properties` group posts by `posterId`, one per property, each in its own group.
const posts = (posterId: string, properties: number, over: Partial<Sighting> = {}) => {
  for (let i = 0; i < properties; i++) {
    sightings.push({
      posterId,
      propertyId: `${posterId}-p${i}`,
      source: 'FACEBOOK_GROUP',
      seenAt: at(DAY),
      updatedAt: at(DAY),
      deletedAt: null,
      postUrl: { primaryLinkUrl: `https://www.facebook.com/groups/${posterId}-g${i}/posts/1` },
      ...over,
    });
  }
};
const nightly = () => runBrokers(createApi(), { now: NOW, since: null });
const recent = () => runBrokers(createApi(), { now: NOW, since: new Date(NOW.getTime() - 15 * 60_000) });

describe('runBrokers', () => {
  it('writes 250 posters in two updates of at most 200, then nothing on the next run', async () => {
    for (let i = 0; i < 250; i++) {
      person(`poster-${i}`);
      posts(`poster-${i}`, 3);
    }

    expect((await nightly()).written.people).toBe(250);
    expect(updates.map((u) => u.ids.length)).toEqual([200, 50]);
    expect([...people.values()].every((p) => p.brokerLikelihood === 'HIGH' && p.propertiesSeen === 3)).toBe(true);

    updates = [];
    expect((await nightly()).written.people).toBe(0);
    expect(updates).toEqual([]);
  });

  it("writes only the four derived fields and leaves a person's decision alone", async () => {
    person('A', { brokerStatus: 'NOT_BROKER' });
    posts('A', 3);

    await nightly();
    expect(updates.flatMap((u) => Object.keys(u.data)).sort()).toEqual(['brokerLikelihood', 'groupsSeen', 'postsSeen', 'propertiesSeen']);
    expect(people.get('A')).toMatchObject({ brokerStatus: 'NOT_BROKER', brokerLikelihood: 'HIGH' });
  });

  it('recounts on the five-minute run only the posters of sightings changed in its window', async () => {
    person('old');
    posts('old', 3);
    person('new');
    posts('new', 2, { updatedAt: at(60_000) });

    const summary = await recent();
    expect(summary.read).toEqual({ sightings: 2, people: 1 });
    expect([people.get('new')!.brokerLikelihood, people.get('old')!.brokerLikelihood]).toEqual(['MEDIUM', null]);
  });

  it('lowers the counts on the five-minute run when a sighting goes to the trash', async () => {
    person('A');
    posts('A', 3);
    await nightly();

    Object.assign(sightings[0], { deletedAt: at(60_000), updatedAt: at(60_000) });
    await recent();
    expect(people.get('A')).toMatchObject({ propertiesSeen: 2, postsSeen: 2, brokerLikelihood: 'MEDIUM' });
  });

  it('resets on the nightly run a person whose posts all left the one-year window', async () => {
    person('A', { postsSeen: 3, propertiesSeen: 3, groupsSeen: 3, brokerLikelihood: 'HIGH' });
    posts('A', 3, { seenAt: at(400 * DAY) });

    expect((await nightly()).written.people).toBe(1);
    expect(people.get('A')).toMatchObject({ postsSeen: null, propertiesSeen: null, groupsSeen: null, brokerLikelihood: null });
  });
});
