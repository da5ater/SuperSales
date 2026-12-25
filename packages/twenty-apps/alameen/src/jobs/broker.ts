// The broker rules (#36), pure: how likely a poster is an outside broker, from the Sightings they posted.
// The signal is different properties, not posts: a private seller reposting one flat in ten groups has one
// property and stays LOW, however many posts. A Sighting with no Property yet counts as a post and never as a
// property, so a missing link never makes anyone HIGH (a false HIGH would keep a real customer from Vivia).

export type SightingSource = 'OWNER' | 'OTHER_OFFICE' | 'FACEBOOK_GROUP' | 'SIGN' | 'OUR_DEAL' | 'REFERRAL';
export type BrokerLikelihood = 'HIGH' | 'MEDIUM' | 'LOW';
export type BrokerStatus = 'BROKER' | 'NOT_BROKER' | 'OUR_REALTOR';
export type OfficeRelationship = 'NONE' | 'PARTNER' | 'BLOCKED';

export type Post = {
  posterId: string;
  propertyId: string | null;
  source: SightingSource;
  postUrl: string | null;
  seenAt: string;
};

// The only Person fields the broker jobs write. brokerStatus is a person's decision and is not here.
export type BrokerCounts = {
  postsSeen: number | null;
  propertiesSeen: number | null;
  groupsSeen: number | null;
  brokerLikelihood: BrokerLikelihood | null;
};

// A poster with no counted post: every derived field empty.
export const NO_POSTS: BrokerCounts = { postsSeen: null, propertiesSeen: null, groupsSeen: null, brokerLikelihood: null };

// Only posts seen in the last year count: a broker who stopped posting drops off the list.
export const BROKER_WINDOW_DAYS = 365;

// A deal of ours or a referral says nothing about whether the poster is a broker.
const NOT_COUNTED = new Set<SightingSource>(['OUR_DEAL', 'REFERRAL']);

// The Facebook group a post was made in: the <id> of facebook.com/groups/<id>/, on any host (www., m., web.).
export const groupOf = (postUrl: string | null): string | null =>
  /facebook\.com\/groups\/([^/?#]+)/i.exec(postUrl ?? '')?.[1]?.toLowerCase() ?? null;

// 3 different properties or more is HIGH, 2 MEDIUM, 1 LOW, none no likelihood.
export const likelihood = (properties: number): BrokerLikelihood | null =>
  properties >= 3 ? 'HIGH' : properties === 2 ? 'MEDIUM' : properties === 1 ? 'LOW' : null;

export const countsAsPost = (post: Pick<Post, 'source' | 'seenAt'>, from: number) =>
  !NOT_COUNTED.has(post.source) && Date.parse(post.seenAt) >= from;

// The counts of every poster with at least one counted post.
export const countPosts = (posts: readonly Post[], now: Date): Map<string, BrokerCounts> => {
  const from = now.getTime() - BROKER_WINDOW_DAYS * 86_400_000;
  const byPoster = new Map<string, { posts: number; properties: Set<string>; groups: Set<string> }>();

  for (const post of posts) {
    if (!countsAsPost(post, from)) continue;
    const seen = byPoster.get(post.posterId) ?? { posts: 0, properties: new Set(), groups: new Set() };
    seen.posts++;
    if (post.propertyId) seen.properties.add(post.propertyId);
    const group = groupOf(post.postUrl);
    if (group) seen.groups.add(group);
    byPoster.set(post.posterId, seen);
  }

  return new Map(
    [...byPoster].map(([posterId, seen]) => [
      posterId,
      {
        postsSeen: seen.posts,
        propertiesSeen: seen.properties.size,
        groupsSeen: seen.groups.size,
        brokerLikelihood: likelihood(seen.properties.size),
      },
    ]),
  );
};

const KEYS = Object.keys(NO_POSTS) as (keyof BrokerCounts)[];

// What to write: each person whose stored counts differ from `counts` (absent means NO_POSTS). A second run
// over the same Sightings writes nothing.
export const planBrokerWrites = (
  people: readonly ({ id: string } & BrokerCounts)[],
  counts: ReadonlyMap<string, BrokerCounts>,
): { id: string; value: BrokerCounts }[] =>
  people.flatMap((person) => {
    const value = counts.get(person.id) ?? NO_POSTS;
    return KEYS.some((key) => person[key] !== value[key]) ? [{ id: person.id, value }] : [];
  });

// Whether Vivia must not reply to this person: their own decision first, then their office's relationship
// with us, then a HIGH likelihood.
export const onBrokerList = (p: {
  brokerStatus: BrokerStatus | null;
  brokerLikelihood: BrokerLikelihood | null;
  officeRelationship: OfficeRelationship | null;
}): boolean => {
  if (p.brokerStatus) return p.brokerStatus === 'BROKER';
  if (p.officeRelationship === 'PARTNER') return false;
  if (p.officeRelationship === 'BLOCKED') return true;
  return p.brokerLikelihood === 'HIGH';
};
