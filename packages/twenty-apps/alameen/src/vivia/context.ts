import {
  LISTING_QUESTION_SAYABILITY,
  LISTING_SAYABILITY,
  MEDIA_SAYABILITY,
  POST_SAYABILITY,
  PROPERTY_SAYABILITY,
  type Sayability,
} from 'src/vivia/sayable';

// The one way anything reaches Vivia. Two layers, both allowlists over sayable.ts:
// viviaQuery selects only sayable and gate columns, so private columns never leave Postgres for her;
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

const isSaid = (rule: Sayability) => rule === 'SAYABLE' || (typeof rule === 'object' && 'say' in rule);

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

const many = (field: string, registry: Registry) => `${field}(first: 200) { edges { node { id ${viviaFields(registry)} } } }`;

// One listing with everything Vivia may say about it.
export const viviaQuery = `query ViviaListing($id: UUID!) {
  listing(filter: { id: { eq: $id } }) {
    id ${viviaFields(LISTING_SAYABILITY)}
    property { id ${viviaFields(PROPERTY_SAYABILITY)} }
    ${many('media', MEDIA_SAYABILITY)}
    ${many('posts', POST_SAYABILITY)}
    ${many('questions', LISTING_QUESTION_SAYABILITY)}
  }
}`;

type Edges<T> = { edges: { node: T }[] };

// viviaQuery's answer as buildViviaContext's input.
export const viviaInput = (listing: Row & {
  id: string;
  property: Row | null;
  media: Edges<MediaRow>;
  posts: Edges<Row & { id: string }>;
  questions: Edges<QuestionRow>;
}): ViviaInput => ({
  listing,
  property: listing.property,
  media: listing.media.edges.map((e) => e.node),
  posts: listing.posts.edges.map((e) => e.node),
  questions: listing.questions.edges.map((e) => e.node),
});

const say = (registry: Registry, row: Row): Row =>
  Object.fromEntries([
    ...('id' in row ? [['id', row.id]] : []),
    ...Object.entries(registry).flatMap(([key, rule]) => {
      if (!(key in row)) return [];
      if (isSaid(rule)) return [[key, row[key]]];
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
