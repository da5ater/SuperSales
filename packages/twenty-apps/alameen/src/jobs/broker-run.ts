// The broker jobs' reads and writes around the pure rules in src/jobs/broker.ts. Every value is derived from
// the Sightings as they are now, with no state from an earlier run, so a rerun, an overlap of the two jobs or
// a run killed midway all end in the same counts.
import { type createApi, WITH_DELETED } from 'src/jobs/api';
import { BROKER_WINDOW_DAYS, type BrokerCounts, countPosts, planBrokerWrites, type Post, type SightingSource } from 'src/jobs/broker';

type Api = ReturnType<typeof createApi>;

type Sighting = {
  posterId: string;
  propertyId: string | null;
  source: SightingSource;
  seenAt: string;
  postUrl: { primaryLinkUrl: string | null } | null;
};
type Person = { id: string } & BrokerCounts;

const SIGHTING_FIELDS = 'posterId propertyId source seenAt postUrl { primaryLinkUrl }';
const PERSON_FIELDS = 'id postsSeen propertiesSeen groupsSeen brokerLikelihood';

const post = (s: Sighting): Post => ({
  posterId: s.posterId,
  propertyId: s.propertyId,
  source: s.source,
  seenAt: s.seenAt,
  postUrl: s.postUrl?.primaryLinkUrl ?? null,
});

// `since` null: every poster, and every person who still holds counts (so one whose posts all left the window
// or the trash is reset). Otherwise only the posters of Sightings changed at or after `since`, trashed ones
// included, so a Sighting put in the trash lowers its poster's counts on the next run. A Sighting moved to
// another poster is seen for its new poster only; the nightly run corrects the old one.
export const runBrokers = async (api: Api, { now, since }: { now: Date; since: Date | null }) => {
  const started = Date.now();
  const inWindow = `seenAt: { gte: "${new Date(now.getTime() - BROKER_WINDOW_DAYS * 86_400_000).toISOString()}" }`;

  let sightings: Sighting[];
  let people: Person[];
  if (since === null) {
    sightings = await api.readAll<Sighting>('sightings', SIGHTING_FIELDS, `{ posterId: { is: NOT_NULL }, ${inWindow} }`);
    const counted = new Map((await api.readAll<Person>('people', PERSON_FIELDS, '{ postsSeen: { is: NOT_NULL } }')).map((p) => [p.id, p]));
    const uncounted = [...new Set(sightings.map((s) => s.posterId))].filter((id) => !counted.has(id));
    people = [...counted.values(), ...(await api.readWhereIn<Person>('people', PERSON_FIELDS, 'id', uncounted))];
  } else {
    const changed = await api.readAll<{ posterId: string }>(
      'sightings',
      'posterId',
      `{ posterId: { is: NOT_NULL }, updatedAt: { gte: "${since.toISOString()}" }, ${WITH_DELETED} }`,
    );
    const posterIds = [...new Set(changed.map((s) => s.posterId))];
    sightings = await api.readWhereIn<Sighting>('sightings', SIGHTING_FIELDS, 'posterId', posterIds, inWindow);
    people = await api.readWhereIn<Person>('people', PERSON_FIELDS, 'id', posterIds);
  }

  const writes = planBrokerWrites(people, countPosts(sightings.map(post), now));
  const written = await api.updateByValue('Person', 'People', writes, (value) => value);
  return { read: { sightings: sightings.length, people: people.length }, written: { people: written }, apiCalls: api.calls(), ms: Date.now() - started };
};
