import { BROKER_WINDOW_DAYS, countsAsPost, type Post } from 'src/jobs/broker';

export type OfficeSighting = Pick<Post, 'posterId' | 'source' | 'seenAt'> & { id: string };
export type OfficePost = { officeId: string; sightingId: string | null; postedAt: string | null };

export const officeWindowStart = (now: Date) => now.getTime() - BROKER_WINDOW_DAYS * 86_400_000;

const inWindow = (post: OfficePost, from: number): post is OfficePost & { postedAt: string } =>
  post.postedAt !== null && Date.parse(post.postedAt) >= from;

export const officeContributions = <S extends OfficeSighting, G extends OfficePost>(
  posts: readonly S[],
  companyOf: ReadonlyMap<string, string | null>,
  now: Date,
  groupPosts: readonly G[],
) => {
  const from = officeWindowStart(now);
  type Dated = G & { postedAt: string };
  const linked = new Map<string, { officeId: string; observation: S; originals: Dated[] }>();
  const direct: Dated[] = [];
  for (const observation of posts) {
    const officeId = companyOf.get(observation.posterId);
    if (officeId && countsAsPost(observation, from)) {
      linked.set(observation.id, { officeId, observation, originals: [] });
    }
  }
  for (const post of groupPosts) {
    if (!inWindow(post, from)) continue;
    const pair = post.sightingId && linked.get(post.sightingId);
    if (pair && pair.officeId === post.officeId) pair.originals.push(post);
    else direct.push(post);
  }
  return { linked: linked.values(), direct };
};

export const countOffices = (
  posts: readonly OfficeSighting[],
  companyOf: ReadonlyMap<string, string | null>,
  now: Date,
  groupPosts: readonly OfficePost[] = [],
): Map<string, number> => {
  const offices = new Map<string, number>();
  const { linked, direct } = officeContributions(posts, companyOf, now, groupPosts);
  const add = (id: string) => offices.set(id, (offices.get(id) ?? 0) + 1);
  for (const { officeId } of linked) add(officeId);
  for (const { officeId } of direct) add(officeId);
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
