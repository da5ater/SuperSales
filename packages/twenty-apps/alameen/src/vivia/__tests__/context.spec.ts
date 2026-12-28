import { describe, expect, it } from 'vitest';

import { buildViviaContext, parseSelection, viviaFields, viviaQuery } from 'src/vivia/context';
import { type MediaRow, type Row } from 'src/vivia/media';
import {
  LISTING_QUESTION_SAYABILITY,
  LISTING_SAYABILITY,
  MEDIA_SAYABILITY,
  POST_SAYABILITY,
  PROPERTY_SAYABILITY,
  type Sayability,
} from 'src/vivia/sayable';

type Registry = Readonly<Record<string, Sayability>>;
type ObjectName = keyof typeof PRIVATE;

// Mohamed, 2026-12-09 (B9 answer 2): exactly these are private; everything else on Listing and Property Vivia
// may say. The test's own copy, not read from sayable.ts, so a field flipped there fails here. A change to
// this list is a product decision.
const PRIVATE = {
  listing: ['askingGapPercent', 'bottomPrice', 'createdBy', 'deals', 'feePaperSignedAt', 'marketingCampaigns', 'matches', 'netPriceToSeller', 'opsEvents', 'owner', 'priceDropPlan', 'seenBy', 'updatedBy', 'viewings',
    // B6b (full send, a decision to check): who brought us the listing is a person, like owner.
    'sourcedBy',
    // Not private: the stored copy of the readiness the context computes itself.
    'limitedReplies', 'viviaCheckedAt', 'viviaMissing', 'viviaProgress', 'viviaReady',
    // B99: the brother's drop zone.
    'postUpload',
    // #65 (full send, a decision to check): which buyers were offered the listing, like matches.
    'proposals',
    // #73: the offices the listing was shared with and the split agreed.
    'shares',
    // #114: the badge's raw parts read wrong without the rule (an unapproved visit, a lapsed end date); the photo
    // and Mohamed's approval are the office's proof.
    'trustedUntil', 'visitApprovedAt', 'visitApprovedFor', 'visitPhoto', 'visitedAt'],
  property: [
    'coOwners',
    'frontage', 'irrigation', 'permittedUse', 'roadAccess',
    'createdBy',
    'deals',
    'listings',
    'marketEstimate',
    'marketStatus',
    'media',
    'notes',
    'opsEvents',
    'ourEstimate',
    'ourEstimateAt',
    'sightings',
    'titleHolder',
    'updatedBy',
    'viewings',
  ],
  media: ['checksum', 'createdBy', 'deletedAt', 'listing', 'post', 'property', 'sends', 'specIssues', 'updatedBy', 'whatsappMediaExpiresAt', 'whatsappMediaId'],
  // B99: a draft's state gates it out, and why a publish failed is ours.
  post: ['createdBy', 'leads', 'listing', 'media', 'publishError', 'publishStartedAt', 'stats', 'status', 'updatedBy'],
  question: Object.keys(LISTING_QUESTION_SAYABILITY).concat('listingId'),
} as const;
const isPrivate = (object: ObjectName, field: string) => (PRIVATE[object] as readonly string[]).includes(field);

type Selection = ReturnType<typeof parseSelection>;

// A composite value with a SAY sentinel in every key its selection names, at every depth, and a PRIVATE one in
// a key it does not name; a list (FILES) holds one such item.
const compositeSentinel = (path: string, selection: Selection): Row => ({
  ...Object.fromEntries(
    Object.entries(selection).map(([key, sub]) => [key, sub === true ? `«SAY:${path}.${key}»` : [compositeSentinel(`${path}.${key}`, sub)]]),
  ),
  secret: `«PRIVATE:${path}.other»`,
});
const compositeLeaves = (path: string, selection: Selection): string[] =>
  Object.entries(selection).flatMap(([key, sub]) => (sub === true ? [`«SAY:${path}.${key}»`] : compositeLeaves(`${path}.${key}`, sub)));

// A row where every field of the registry holds a sentinel naming its class (from PRIVATE above), object and
// field, plus a key no registry knows. NESTED fields are filled by the case itself.
const sentinelRow = (object: ObjectName, registry: Registry, overrides: Row = {}): Row => ({
  ...Object.fromEntries(
    Object.entries(registry).flatMap(([field, rule]): [string, unknown][] => {
      if (rule === 'NESTED') return [];
      const sentinel = `«${isPrivate(object, field) ? 'PRIVATE' : 'SAY'}:${object}.${field}»`;
      if (typeof rule === 'object' && 'pick' in rule)
        return [[field, { ...Object.fromEntries(rule.pick.map((f) => [f, `«SAY:${object}.${field}.${f}»`])), secret: `«PRIVATE:${object}.${field}.other»` }]];
      if (typeof rule === 'object' && 'say' in rule && !isPrivate(object, field))
        return [[field, [compositeSentinel(`${object}.${field}`, parseSelection(rule.say))]]];
      return [[field, sentinel]];
    }),
  ),
  notInAnyRegistry: `«PRIVATE:${object}.extra»`,
  ...overrides,
});

const LISTING_ID = 'listing-1';

// Every combination of the media gates: only PUBLIC, hashed, live, with a file, not a paper scan and on this
// listing reaches Vivia.
const GATES = {
  visibility: ['PUBLIC', 'INTERNAL'],
  kind: ['PHOTO', 'VIDEO', 'DOCUMENT'],
  stage: ['EDITED', 'RAW'],
  shot: ['KITCHEN', 'PAPERS', null],
  deletedAt: [null, '2026-12-01T00:00:00Z'],
  checksum: ['«PRIVATE:media.checksum»', null],
  listingId: [LISTING_ID, 'listing-2'],
  file: [[{ fileId: 'f', label: 'x' }], []],
} as const;
const combos = Object.entries(GATES).reduce<Record<string, unknown>[]>(
  (rows, [field, values]) => rows.flatMap((row) => values.map((value) => ({ ...row, [field]: value }))),
  [{}],
);
const media = combos.map((gates, index) => ({
  ...sentinelRow('media', MEDIA_SAYABILITY, gates),
  id: `media-${index}`,
})) as unknown as MediaRow[];
const kept = media.filter(
  (m) =>
    m.visibility === 'PUBLIC' &&
    m.kind !== 'DOCUMENT' &&
    (m.kind !== 'VIDEO' || m.stage === 'EDITED') &&
    m.shot !== 'PAPERS' &&
    m.deletedAt === null &&
    m.checksum !== null &&
    m.listingId === LISTING_ID &&
    (m.file?.length ?? 0) > 0,
);

const input = {
  listing: {
    ...sentinelRow('listing', LISTING_SAYABILITY, {
      owner: { name: '«PRIVATE:owner.name»', phones: { primaryPhoneNumber: '«PRIVATE:owner.phone»' } },
    }),
    id: LISTING_ID,
  },
  property: sentinelRow('property', PROPERTY_SAYABILITY, { propertyType: 'APARTMENT' }),
  media,
  posts: [
    { ...sentinelRow('post', POST_SAYABILITY, { status: 'PUBLISHED' }), id: 'post-1' },
    { ...sentinelRow('post', POST_SAYABILITY, { status: 'DRAFT', caption: '«DRAFT:caption»' }), id: 'post-draft' },
  ],
  questions: [
    { ...sentinelRow('question', LISTING_QUESTION_SAYABILITY), id: 'question-answered' },
    { ...sentinelRow('question', LISTING_QUESTION_SAYABILITY, { question: '«OPEN:question»', answer: null }), id: 'question-open' },
    { ...sentinelRow('question', LISTING_QUESTION_SAYABILITY, { question: '«OPEN:blank»', answer: '  ' }), id: 'question-blank' },
  ],
} as unknown as Parameters<typeof buildViviaContext>[0];

const NOW = new Date('2026-12-09T09:00:00Z');
const json = JSON.stringify(buildViviaContext(input, NOW));
const found = (pattern: RegExp) => [...new Set(json.match(pattern) ?? [])].sort();

// Every SAY sentinel the input holds, except the media gate fields the cases set to real values.
const sayable = (object: ObjectName, registry: Registry, skip: readonly string[] = []) =>
  Object.entries(registry).flatMap(([field, rule]) => {
    if (rule === 'NESTED' || skip.includes(field) || isPrivate(object, field)) return [];
    if (typeof rule === 'object' && 'pick' in rule) return rule.pick.map((f) => `«SAY:${object}.${field}.${f}»`);
    if (typeof rule === 'object' && 'say' in rule) return compositeLeaves(`${object}.${field}`, parseSelection(rule.say));
    return [`«SAY:${object}.${field}»`];
  });

describe('buildViviaContext', () => {
  it('holds no private field, owner detail or unknown key', () => {
    expect(found(/«PRIVATE:[^»]*»/g)).toEqual([]);
  });

  it('holds no internal, unhashed, trashed, fileless, paper or other-listing media', () => {
    expect(found(/media-\d+/g)).toEqual(kept.map((m) => m.id).sort());
    expect(kept.length).toBe(6);
  });

  it('holds no draft post (#99)', () => {
    expect(json).not.toContain('post-draft');
    expect(json).not.toContain('«DRAFT:caption»');
  });

  it('holds no open question', () => {
    expect(found(/«OPEN:[^»]*»/g)).toEqual([]);
    expect(json).not.toContain('question-open');
    expect(json).not.toContain('question-blank');
  });

  // The positive half: an empty or truncated context cannot pass the checks above.
  it('holds every sayable field of every object', () => {
    const expected = [
      ...sayable('listing', LISTING_SAYABILITY),
      ...sayable('property', PROPERTY_SAYABILITY, ['propertyType']),
      ...sayable('media', MEDIA_SAYABILITY, Object.keys(GATES)),
      ...sayable('post', POST_SAYABILITY),
      ...sayable('question', LISTING_QUESTION_SAYABILITY),
    ].sort();

    expect(buildViviaContext(input, NOW).property?.propertyType).toBe('APARTMENT');
    expect(found(/«SAY:[^»]*»/g)).toEqual(expected);
    expect(json).not.toContain('question-answered');
    expect(json).toContain('post-1');
  });

  it('lists the photos by shot, then by order', () => {
    const photos = buildViviaContext({
      ...input,
      media: (['BATH', null, 'LIVING_ROOM', 'KITCHEN', 'KITCHEN'] as const).map((shot, index) => ({
        ...kept[0],
        id: `m${index}`,
        shot,
        sortOrder: index === 3 ? 2 : 1,
      })),
    }, NOW).media.map((m) => m.id);

    expect(photos).toEqual(['m2', 'm4', 'm3', 'm0', 'm1']);
  });
});

describe('viviaQuery', () => {
  // The private fields each selection may hold: only the gate columns, read to decide which rows she sees.
  const GATE_COLUMNS: Record<ObjectName, readonly string[]> = { listing: [], property: ['frontage', 'irrigation', 'permittedUse', 'roadAccess'], media: ['checksum', 'deletedAt'], post: ['status'], question: ['answer', 'answerApproval', 'listingId', 'question'] };

  it.each([
    ['listing', LISTING_SAYABILITY],
    ['property', PROPERTY_SAYABILITY],
    ['media', MEDIA_SAYABILITY],
    ['post', POST_SAYABILITY],
    ['question', LISTING_QUESTION_SAYABILITY],
  ] as const)('selects no private %s field but its gates, and no signed file url', (object, registry: Registry) => {
    const selected = new Set(viviaFields(registry).match(/[A-Za-z]+/g));

    expect([...selected].filter((field) => isPrivate(object, field)).sort()).toEqual([...GATE_COLUMNS[object]]);
    expect(viviaFields(registry)).not.toMatch(/(file|thumbnail) \{[^}]*\burl\b/);
    expect(viviaQuery).toContain(viviaFields(registry));
  });

  it('reads only published posts of the listing, on the server', () => {
    expect(viviaQuery.replace(/\s+/g, ' ')).toContain('posts(first: 200, filter: { listingId: { eq: $id }, status: { eq: PUBLISHED } }');
  });

  it('reads only public, hashed, live media of the listing, oldest first, on the server', () => {
    expect(viviaQuery.replace(/\s+/g, ' ')).toContain(
      'medias(first: 200, filter: { listingId: { eq: $id }, visibility: { eq: PUBLIC }, checksum: { is: NOT_NULL }, deletedAt: { is: NULL } }, ' +
        'orderBy: [{ createdAt: AscNullsFirst }, { id: AscNullsFirst }])',
    );
  });
});
