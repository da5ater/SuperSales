import { BROKER_WINDOW_DAYS, countsAsPost, type Post } from 'src/jobs/broker';

export type OfficePost = { officeId: string; postedAt: string | null };

export const officeWindowStart = (now: Date) => now.getTime() - BROKER_WINDOW_DAYS * 86_400_000;

export const countsDirectly = (postedAt: string | null, from: number): postedAt is string =>
  postedAt !== null && Date.parse(postedAt) >= from;

export const countOffices = (
  posts: readonly Pick<Post, 'posterId' | 'source' | 'seenAt'>[],
  companyOf: ReadonlyMap<string, string | null>,
  now: Date,
  groupPosts: readonly OfficePost[] = [],
): Map<string, number> => {
  const offices = new Map<string, number>();
  const from = officeWindowStart(now);
  const add = (id: string) => offices.set(id, (offices.get(id) ?? 0) + 1);
  for (const post of posts) {
    const office = companyOf.get(post.posterId);
    if (office && countsAsPost(post, from)) add(office);
  }
  for (const post of groupPosts) {
    if (countsDirectly(post.postedAt, from)) add(post.officeId);
  }
  return offices;
};

// What to write: each office whose stored count differs from `counts` (absent means null). A second run over
// the same Sightings writes nothing.
export const planOfficeWrites = (
  offices: readonly { id: string; listingsSeen: number | null }[],
  counts: ReadonlyMap<string, number>,
): { id: string; value: number | null }[] =>
  offices.flatMap((office) => {
    const value = counts.get(office.id) ?? null;
    return office.listingsSeen === value ? [] : [{ id: office.id, value }];
  });
