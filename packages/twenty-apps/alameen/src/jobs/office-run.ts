// The office job's reads and writes around the pure rules in src/jobs/office.ts. Like the broker jobs, every
// value comes from the Sightings as they are now, so a rerun or a run killed midway ends in the same counts.
import type { createApi } from 'src/jobs/api';
import { type Post } from 'src/jobs/broker';
import { countOffices, type OfficePost, officeWindowStart, planOfficeWrites } from 'src/jobs/office';

type Api = ReturnType<typeof createApi>;

type Sighting = Pick<Post, 'posterId' | 'source' | 'seenAt'>;
type Office = { id: string; listingsSeen: number | null };

export const runOffices = async (api: Api, { now }: { now: Date }) => {
  const started = Date.now();
  const from = new Date(officeWindowStart(now)).toISOString();

  const sightings = await api.readAll<Sighting>('sightings', 'posterId source seenAt', `{ posterId: { is: NOT_NULL }, seenAt: { gte: "${from}" } }`);
  // An office's own posts in the groups (group-sort links them); postedAt is the post's own time.
  const groupPosts = await api.readAll<OfficePost>(
    'groupPosts',
    'officeId postedAt',
    `{ officeId: { is: NOT_NULL }, postedAt: { gte: "${from}" } }`,
  );
  const posterIds = [...new Set(sightings.map((sighting) => sighting.posterId))];
  const people = await api.readWhereIn<{ id: string; companyId: string | null }>('people', 'id companyId', 'id', posterIds);
  const companyOf = new Map(people.map((person) => [person.id, person.companyId]));

  // Offices that hold a count are read too, so one whose posts all left the window is reset to null.
  const stored = await api.readAll<Office>('companies', 'id listingsSeen', '{ listingsSeen: { is: NOT_NULL } }');
  const known = new Set(stored.map((office) => office.id));
  const posterCompanyIds = [
    ...new Set([
      ...people.flatMap((person) => (person.companyId && !known.has(person.companyId) ? [person.companyId] : [])),
      ...groupPosts.flatMap((post) => (known.has(post.officeId) ? [] : [post.officeId])),
    ]),
  ];
  const companies = [...stored, ...(await api.readWhereIn<Office>('companies', 'id listingsSeen', 'id', posterCompanyIds))];

  const writes = planOfficeWrites(companies, countOffices(sightings, companyOf, now, groupPosts));
  const written = await api.updateByValue('Company', 'Companies', writes, (value) => ({ listingsSeen: value }));
  return {
    read: { sightings: sightings.length, groupPosts: groupPosts.length, people: people.length, companies: companies.length },
    written: { companies: written },
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };
};
