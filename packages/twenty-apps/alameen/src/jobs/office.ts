// The office count (#97), pure: how many posts the people of an office were seen making. It is the sum of
// their postsSeen, counted from the Sightings with the broker rules (countPosts) so it never waits for
// broker-nightly to have run first. An office with no counted post has no count (null, never 0), like a poster.
import { countPosts, type Post } from 'src/jobs/broker';

// listingsSeen of every office with at least one counted post; a poster with no company counts for no office.
export const countOffices = (posts: readonly Post[], companyOf: ReadonlyMap<string, string | null>, now: Date): Map<string, number> => {
  const offices = new Map<string, number>();
  for (const [posterId, counts] of countPosts(posts, now)) {
    const companyId = companyOf.get(posterId);
    if (companyId && counts.postsSeen) offices.set(companyId, (offices.get(companyId) ?? 0) + counts.postsSeen);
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
