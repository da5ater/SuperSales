import {
  LISTING_QUESTION_SAYABILITY,
  LISTING_SAYABILITY,
  MEDIA_SAYABILITY,
  POST_SAYABILITY,
  PROPERTY_SAYABILITY,
  type Sayability,
} from 'src/vivia/sayable';

// The one way anything reaches Vivia. Two layers, both allowlists over sayable.ts:
// viviaQuery selects only sayable and gate columns, and only media that pass the gate, so private columns and
// internal media never leave Postgres for her;
// buildViviaContext copies only sayable fields of the rows it is given, whatever else they hold.

export type Row = Readonly<Record<string, unknown>>;
type Registry = Readonly<Record<string, Sayability>>;

// The columns a media row needs for the gate: set by viviaQuery, required by the type.
export type MediaRow = Row & {
  id: string;
  listingId: string | null;
  visibility: string;
  kind: string;
  shot: string | null;
  checksum: string | null;
  deletedAt: string | null;
  file: readonly unknown[] | null;
};
export type QuestionRow = Row & { id: string; answer: string | null };

export type ViviaInput = {
  listing: Row & { id: string };
  property: Row | null;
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
// The order media are read in, so the limit always keeps the same rows: oldest first.
export const VIVIA_MEDIA_ORDER = '{ createdAt: AscNullsFirst }';

// One listing with everything Vivia may say about it.
export const viviaQuery = `query ViviaListing($id: UUID!) {
  listing(filter: { id: { eq: $id } }) {
    id ${viviaFields(LISTING_SAYABILITY)}
    property { id ${viviaFields(PROPERTY_SAYABILITY)} }
  }
  ${many('medias', MEDIA_SAYABILITY, VIVIA_MEDIA_FILTER, VIVIA_MEDIA_ORDER)}
  ${many('posts', POST_SAYABILITY, '', '{ postedAt: DescNullsLast }')}
  ${many('listingQuestions', LISTING_QUESTION_SAYABILITY, '', '{ askedAt: DescNullsLast }')}
}`;

type Edges<T> = { edges: { node: T }[] };

// viviaQuery's answer as buildViviaContext's input.
export const viviaInput = (data: {
  listing: Row & { id: string; property: Row | null };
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

const say = (registry: Registry, row: Row): Row =>
  Object.fromEntries([
    ...('id' in row ? [['id', row.id]] : []),
    ...Object.entries(registry).flatMap(([key, rule]) => {
      if (!(key in row)) return [];
      if (rule === 'SAYABLE') return [[key, row[key]]];
      if (typeof rule === 'object' && 'say' in rule) return [[key, project(row[key], parseSelection(rule.say))]];
      if (typeof rule === 'object' && 'pick' in rule) {
        const linked = row[key] as Row | null;
        return [[key, linked === null ? null : Object.fromEntries(rule.pick.map((field) => [field, linked[field] ?? null]))]];
      }
      return [];
    }),
  ]);

// Option order of Media.shot, which the photos are listed in; no shot goes last.
const SHOT_ORDER = ['LIVING_ROOM', 'BEDROOM', 'KITCHEN', 'BATH', 'VIEW', 'STREET', 'BUILDING'];
const shotRank = (shot: string | null) => (shot !== null && SHOT_ORDER.includes(shot) ? SHOT_ORDER.indexOf(shot) : SHOT_ORDER.length);

// A file Vivia may send: on this listing, public, hashed (so its duplicate check ran), live, with a file,
// and never a paper scan, even one marked public by mistake.
export const isViviaMedia = (media: MediaRow, listingId: string): boolean =>
  media.listingId === listingId &&
  media.visibility === 'PUBLIC' &&
  media.checksum !== null &&
  media.deletedAt === null &&
  (media.file?.length ?? 0) > 0 &&
  media.kind !== 'DOCUMENT' &&
  media.shot !== 'PAPERS';

export const buildViviaContext = ({ listing, property, media, posts, questions }: ViviaInput): ViviaContext => ({
  listing: say(LISTING_SAYABILITY, listing),
  property: property === null ? null : say(PROPERTY_SAYABILITY, property),
  media: media
    .filter((m) => isViviaMedia(m, listing.id))
    .slice().sort((a, b) => shotRank(a.shot) - shotRank(b.shot) || Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
    .map((m) => say(MEDIA_SAYABILITY, m)),
  posts: posts.map((p) => say(POST_SAYABILITY, p)),
  // Only approved answers: an open question has nothing for her to say.
  questions: questions.filter((q) => (q.answer ?? '').trim() !== '').map((q) => say(LISTING_QUESTION_SAYABILITY, q)),
});
