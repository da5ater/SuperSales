import { needsFinishing, typeFacts } from 'src/fields/type-facts';
import { appliesToProperty, approved, topicOf } from 'src/vivia/answer';
import {
  LISTING_QUESTION_SAYABILITY,
  LISTING_SAYABILITY,
  MEDIA_SAYABILITY,
  POST_SAYABILITY,
  PROPERTY_SAYABILITY,
  type Sayability,
} from 'src/vivia/sayable';
import { isViviaMedia, type MediaRow, type Row } from 'src/vivia/media';
import { readiness, type Readiness, type ReadinessListing, type ReadinessProperty } from 'src/vivia/readiness';

// The one way anything reaches Vivia. Two layers, both allowlists over sayable.ts:
// viviaQuery selects only sayable and gate columns, and only media that pass the gate, so private columns and
// internal media never leave Postgres for her;
// buildViviaContext copies only sayable fields of the rows it is given, whatever else they hold.

type Registry = Readonly<Record<string, Sayability>>;

export type QuestionRow = Row & { id: string; answer: string | null };

export type ViviaInput = {
  listing: Row & ReadinessListing;
  property: (Row & ReadinessProperty) | null;
  media: readonly MediaRow[];
  posts: readonly (Row & { id: string })[];
  questions: readonly QuestionRow[];
};

export type ViviaContext = {
  listing: Row;
  property: Row | null;
  media: Row[];
  posts: Row[];
  questions: Row[];
  readiness: Readiness;
};

// The GraphQL selection of a registry: sayable fields, picked relation fields, and gate columns.
export const viviaFields = (registry: Registry): string =>
  Object.entries(registry)
    .flatMap(([key, rule]) => {
      if (rule === 'SAYABLE') return [key];
      if (typeof rule !== 'object') return [];
      if ('say' in rule) return [`${key} ${rule.say}`];
      if ('pick' in rule) return [`${key} { ${rule.pick.join(' ')} }`];
      return [rule.gate];
    })
    .join(' ');

// At most this many rows of each list a listing has (media, posts, questions): one page of Twenty's.
export const VIVIA_LIST_LIMIT = 200;

// A list of the listing's rows as a root query: a nested one-to-many field ignores filter, orderBy and first
// (Twenty's nested-relations processor applies only the join), so only a root query can filter on the server.
const many = (plural: string, registry: Registry, filter: string, orderBy: string) =>
  `${plural}(first: ${VIVIA_LIST_LIMIT}, filter: { listingId: { eq: $id }${filter} }, orderBy: [${orderBy}, { id: AscNullsFirst }]) {
    edges { node { id ${viviaFields(registry)} } } }`;

// The media gate on the server too: internal, unhashed and trashed media never leave Postgres for her.
// buildViviaContext checks every gate again (isViviaMedia), so this filter is not the only line.
export const VIVIA_MEDIA_FILTER = ', visibility: { eq: PUBLIC }, checksum: { is: NOT_NULL }, deletedAt: { is: NULL }';
// Only published posts: a draft of the post helper (#99) is not something to tell a buyer about. A post
// written before #99 has the default, PUBLISHED.
export const VIVIA_POST_FILTER = ', status: { eq: PUBLISHED }';
// The order media are read in, so the limit always keeps the same rows: oldest first.
export const VIVIA_MEDIA_ORDER = '{ createdAt: AscNullsFirst }';

// One listing with everything Vivia may say about it.
export const viviaQuery = `query ViviaListing($id: UUID!) {
  listing(filter: { id: { eq: $id } }) {
    id ${viviaFields(LISTING_SAYABILITY)}
    property { id ${viviaFields(PROPERTY_SAYABILITY)} }
  }
  ${many('medias', MEDIA_SAYABILITY, VIVIA_MEDIA_FILTER, VIVIA_MEDIA_ORDER)}
  ${many('posts', POST_SAYABILITY, VIVIA_POST_FILTER, '{ postedAt: DescNullsLast }')}
  ${many('listingQuestions', LISTING_QUESTION_SAYABILITY, '', '{ askedAt: DescNullsLast }')}
}`;

type Edges<T> = { edges: { node: T }[] };

// viviaQuery's answer as buildViviaContext's input.
export const viviaInput = (data: {
  listing: Row & ReadinessListing & { property: (Row & ReadinessProperty) | null };
  medias: Edges<MediaRow>;
  posts: Edges<Row & { id: string }>;
  listingQuestions: Edges<QuestionRow>;
}): ViviaInput => ({
  listing: data.listing,
  property: data.listing.property,
  media: data.medias.edges.map((e) => e.node),
  posts: data.posts.edges.map((e) => e.node),
  questions: data.listingQuestions.edges.map((e) => e.node),
});

// A GraphQL selection as a tree: '{ a b { c } }' is { a: true, b: { c: true } }.
type Selection = { readonly [key: string]: true | Selection };
export const parseSelection = (say: string): Selection => {
  const tokens = say.match(/[{}]|[A-Za-z_]\w*/g) ?? [];
  let at = 0;
  const block = (): Selection => {
    const tree: Record<string, true | Selection> = {};
    at++; // {
    while (tokens[at] !== '}' && at < tokens.length) {
      const key = tokens[at++];
      tree[key] = tokens[at] === '{' ? block() : true;
    }
    at++; // }
    return tree;
  };
  return block();
};

// Only the keys of `selection`, at every depth, of a composite value (an object, or a list of them).
const project = (value: unknown, selection: Selection): unknown => {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map((item) => project(item, selection));
  const object = value as Row;
  return Object.fromEntries(
    Object.entries(selection).map(([key, sub]) => [key, sub === true ? (object[key] ?? null) : project(object[key], sub)]),
  );
};

const say = (registry: Registry, row: Row): Record<string, unknown> =>
  Object.fromEntries([
    ...('id' in row ? [['id', row.id]] : []),
    ...Object.entries(registry).flatMap(([key, rule]) => {
      if (!(key in row)) return [];
      if (rule === 'SAYABLE') return [[key, row[key]]];
      if (typeof rule === 'object' && 'say' in rule) return [[key, project(row[key], parseSelection(rule.say))]];
      if (typeof rule === 'object' && 'pick' in rule) {
        const linked = row[key] as Row | null | undefined;
        return [[key, linked == null ? null : Object.fromEntries(rule.pick.map((field) => [field, linked[field] ?? null]))]];
      }
      return [];
    }),
  ]);

// Option order of Media.shot, which the photos are listed in; no shot goes last.
const SHOT_ORDER = ['LIVING_ROOM', 'BEDROOM', 'KITCHEN', 'BATH', 'VIEW', 'STREET', 'BUILDING'];
const shotRank = (shot: string | null) => (shot !== null && SHOT_ORDER.includes(shot) ? SHOT_ORDER.indexOf(shot) : SHOT_ORDER.length);

const publicProperty = (property: NonNullable<ViviaInput['property']>) => {
  const result = say(PROPERTY_SAYABILITY, property);
  const applicable = typeFacts(property.propertyType);
  if (!applicable.includes('floor')) {
    delete result.floor;
    delete result.isTopFloor;
  }
  if (!applicable.includes('rooms')) {
    delete result.rooms;
    delete result.receptionLayout;
  }
  if (!needsFinishing(property.propertyType)) delete result.finishing;
  return result;
};

export const buildViviaContext = ({ listing, property, media, posts, questions }: ViviaInput, now: Date): ViviaContext => ({
  listing: say(LISTING_SAYABILITY, listing),
  property: property === null ? null : publicProperty(property),
  media: media
    .filter((m) => isViviaMedia(m, listing.id) && (m.kind !== 'VIDEO' || m.stage === 'EDITED' || m.stage === 'PUBLISHED'))
    .sort((a, b) => shotRank(a.shot) - shotRank(b.shot) || Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
    .map((m) => say(MEDIA_SAYABILITY, m)),
  posts: posts.filter((p) => (p.status ?? 'PUBLISHED') === 'PUBLISHED').map((p) => say(POST_SAYABILITY, p)),
  questions: questions.flatMap((q) => {
    const topic = typeof q.question === 'string' && topicOf(q.question);
    if (topic && !appliesToProperty(topic, property?.propertyType)) return [];
    const answer = approved(q, listing, property?.id, now);
    return answer ? [answer] : [];
  }),
  // Computed now, not read from the stored viviaReady, so it is never a stale cache. It counts the media
  // viviaQuery read, at most VIVIA_LIST_LIMIT (see readiness.ts).
  readiness: readiness(listing, property, media, now),
});
