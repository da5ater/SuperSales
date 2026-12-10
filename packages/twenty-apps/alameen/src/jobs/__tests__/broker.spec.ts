import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  BROKER_WINDOW_DAYS,
  type BrokerCounts,
  countPosts,
  groupOf,
  likelihood,
  NO_POSTS,
  onBrokerList,
  planBrokerWrites,
  type Post,
} from 'src/jobs/broker';

const NOW = new Date('2026-12-10T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

// A post by A in a Facebook group, seen yesterday.
const post = (over: Partial<Post> = {}): Post => ({
  posterId: 'A',
  propertyId: 'p1',
  source: 'FACEBOOK_GROUP',
  postUrl: 'https://www.facebook.com/groups/g1/posts/1',
  seenAt: daysAgo(1),
  ...over,
});
const countsOf = (posts: Post[]) => countPosts(posts, NOW).get('A');

describe('groupOf', () => {
  it.each([
    ['https://www.facebook.com/groups/desouk.flats/posts/123', 'desouk.flats'],
    ['https://m.facebook.com/groups/12345/permalink/9/', '12345'],
    ['facebook.com/groups/ABC?ref=share', 'abc'],
    ['https://web.facebook.com/groups/g2', 'g2'],
    ['https://www.facebook.com/someone/posts/1', null],
    ['https://olx.com.eg/ad/1', null],
    [null, null],
  ])('%s is group %s', (url, group) => {
    expect(groupOf(url)).toBe(group);
  });
});

describe('likelihood', () => {
  it.each([
    [0, null],
    [1, 'LOW'],
    [2, 'MEDIUM'],
    [3, 'HIGH'],
    [12, 'HIGH'],
  ])('%i different properties is %s', (properties, expected) => {
    expect(likelihood(properties)).toBe(expected);
  });
});

describe('countPosts', () => {
  it('counts three group posts of three properties as HIGH (the done-when of #36)', () => {
    expect(countsOf(['p1', 'p2', 'p3'].map((propertyId, i) => post({ propertyId, postUrl: `facebook.com/groups/g${i}/posts/1` })))).toEqual({
      postsSeen: 3,
      propertiesSeen: 3,
      groupsSeen: 3,
      brokerLikelihood: 'HIGH',
    });
  });

  it('keeps a seller reposting one flat LOW, however many posts and groups', () => {
    const reposts = [1, 2, 3, 4, 5].map((i) => post({ postUrl: `https://www.facebook.com/groups/g${i}/posts/${i}` }));
    expect(countsOf(reposts)).toEqual({ postsSeen: 5, propertiesSeen: 1, groupsSeen: 5, brokerLikelihood: 'LOW' });
  });

  it('counts two properties as MEDIUM', () => {
    expect(countsOf([post(), post({ propertyId: 'p2' })])?.brokerLikelihood).toBe('MEDIUM');
  });

  it('counts a post with no property as a post and never as a property', () => {
    expect(countsOf([post({ propertyId: null }), post({ propertyId: null }), post({ propertyId: null })])).toEqual({
      postsSeen: 3,
      propertiesSeen: 0,
      groupsSeen: 1,
      brokerLikelihood: null,
    });
  });

  it('counts a post outside any group with no group', () => {
    expect(countsOf([post({ source: 'SIGN', postUrl: null })])).toEqual({ postsSeen: 1, propertiesSeen: 1, groupsSeen: 0, brokerLikelihood: 'LOW' });
  });

  it.each(['OUR_DEAL', 'REFERRAL'] as const)('leaves %s sightings out of every count', (source) => {
    const posts = ['p1', 'p2', 'p3'].map((propertyId) => post({ propertyId, source }));
    expect(countPosts(posts, NOW).has('A')).toBe(false);
    expect(countsOf([...posts, post({ propertyId: 'p9' })])).toEqual({ postsSeen: 1, propertiesSeen: 1, groupsSeen: 1, brokerLikelihood: 'LOW' });
  });

  it(`counts only posts seen in the last ${BROKER_WINDOW_DAYS} days, the edge included`, () => {
    const posts = [
      post({ propertyId: 'p1', seenAt: daysAgo(BROKER_WINDOW_DAYS) }),
      post({ propertyId: 'p2', seenAt: daysAgo(BROKER_WINDOW_DAYS + 0.001) }),
      post({ propertyId: 'p3', seenAt: daysAgo(400) }),
    ];
    expect(countsOf(posts)).toEqual({ postsSeen: 1, propertiesSeen: 1, groupsSeen: 1, brokerLikelihood: 'LOW' });
    expect(countPosts([posts[2]], NOW).has('A')).toBe(false);
  });

  it('counts each poster on their own', () => {
    const counts = countPosts([post(), post({ propertyId: 'p2' }), post({ posterId: 'B' })], NOW);
    expect([counts.get('A')?.propertiesSeen, counts.get('B')?.propertiesSeen]).toEqual([2, 1]);
  });
});

describe('planBrokerWrites', () => {
  const high: BrokerCounts = { postsSeen: 3, propertiesSeen: 3, groupsSeen: 3, brokerLikelihood: 'HIGH' };

  it('writes only the four derived fields, never brokerStatus or any human field', () => {
    const person = { id: 'A', ...NO_POSTS, brokerStatus: 'NOT_BROKER', asksALot: true };
    const writes = planBrokerWrites([person], new Map([['A', high]]));
    expect(writes).toEqual([{ id: 'A', value: high }]);
    for (const write of writes) expect(Object.keys(write.value).sort()).toEqual(['brokerLikelihood', 'groupsSeen', 'postsSeen', 'propertiesSeen']);
  });

  it('has no way to name another field in its output type', () => {
    expectTypeOf<ReturnType<typeof planBrokerWrites>[number]['value']>().toEqualTypeOf<{
      postsSeen: number | null;
      propertiesSeen: number | null;
      groupsSeen: number | null;
      brokerLikelihood: 'HIGH' | 'MEDIUM' | 'LOW' | null;
    }>();
  });

  it('writes nothing when the stored counts already match (a second run)', () => {
    expect(planBrokerWrites([{ id: 'A', ...high }], new Map([['A', high]]))).toEqual([]);
  });

  it('resets a person whose posts are all gone to no posts', () => {
    expect(planBrokerWrites([{ id: 'A', ...high }], new Map())).toEqual([{ id: 'A', value: NO_POSTS }]);
  });

  it('writes a person with no counts and no posts nothing', () => {
    expect(planBrokerWrites([{ id: 'A', ...NO_POSTS }], new Map())).toEqual([]);
  });

  it('writes a change in any one field', () => {
    expect(planBrokerWrites([{ id: 'A', ...high, groupsSeen: 2 }], new Map([['A', high]]))).toEqual([{ id: 'A', value: high }]);
  });
});

describe('onBrokerList', () => {
  it.each([
    ['a person marked broker, even at LOW', { brokerStatus: 'BROKER', brokerLikelihood: 'LOW', officeRelationship: 'PARTNER' }, true],
    ['a person marked not a broker, even at HIGH', { brokerStatus: 'NOT_BROKER', brokerLikelihood: 'HIGH', officeRelationship: 'BLOCKED' }, false],
    ['our realtor, even at HIGH', { brokerStatus: 'OUR_REALTOR', brokerLikelihood: 'HIGH', officeRelationship: null }, false],
    ['an undecided person of a partner office, even at HIGH', { brokerStatus: null, brokerLikelihood: 'HIGH', officeRelationship: 'PARTNER' }, false],
    ['an undecided person of a blocked office, even with no posts', { brokerStatus: null, brokerLikelihood: null, officeRelationship: 'BLOCKED' }, true],
    ['an undecided person at HIGH', { brokerStatus: null, brokerLikelihood: 'HIGH', officeRelationship: 'NONE' }, true],
    ['an undecided person at MEDIUM', { brokerStatus: null, brokerLikelihood: 'MEDIUM', officeRelationship: null }, false],
    ['nobody we know anything about', { brokerStatus: null, brokerLikelihood: null, officeRelationship: null }, false],
  ] as const)('%s: %s', (_what, person, listed) => {
    expect(onBrokerList(person)).toBe(listed);
  });
});
