// The office count (#97), pure: how many posts an office and its people were seen making. Its people's part is
// the sum of their postsSeen, counted from the Sightings with the broker rules (countPosts) so it never waits for
// broker-nightly to have run first; the office's own part is its posts in the Facebook groups (B15 slice 5). A
// group post that is also a Sighting has no poster, so no post counts twice. An office with no counted post has no
// count (null, never 0), like a poster.
import { BROKER_WINDOW_DAYS, countPosts, type Post } from 'src/jobs/broker';

// A group post group-sort linked to its poster's office.
export type OfficePost = { officeId: string; postedAt: string | null };

// listingsSeen of every office with at least one counted post; a poster with no company counts for no office.
export const countOffices = (
  posts: readonly Post[],
  companyOf: ReadonlyMap<string, string | null>,
  now: Date,
  groupPosts: readonly OfficePost[] = [],
): Map<string, number> => {
  const offices = new Map<string, number>();
  for (const [posterId, counts] of countPosts(posts, now)) {
    const companyId = companyOf.get(posterId);
    if (companyId && counts.postsSeen) offices.set(companyId, (offices.get(companyId) ?? 0) + counts.postsSeen);
  }
  const from = now.getTime() - BROKER_WINDOW_DAYS * 86_400_000;
  for (const post of groupPosts) {
    if (post.postedAt && Date.parse(post.postedAt) >= from) offices.set(post.officeId, (offices.get(post.officeId) ?? 0) + 1);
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
