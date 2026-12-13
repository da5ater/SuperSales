// Measures a sorter against the hand-labelled test set (src/groups/test-posts.json): a confusion table of the
// labels, the label accuracy, and how often a request's budget, type, area and deal type come out right.
// `yarn groups:eval` runs whichever sorter the AI_* settings select (the rules without a key): plug a key in,
// run it, and compare with the rules' table.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { POST_LABELS, type PostLabel, type Sorter, type WishFields } from 'src/groups/sort';

export type TestPost = {
  postId: string;
  text: string;
  label: PostLabel;
  wantsBroker?: boolean;
  wish?: Partial<Pick<WishFields, 'dealType' | 'propertyTypes' | 'areaNames' | 'budgetMax' | 'budgetMin'>> | null;
};

export const loadTestPosts = (): TestPost[] => JSON.parse(readFileSync(join(__dirname, 'test-posts.json'), 'utf8'));

// The areas the test set names: the dev seed's two, then others around Desouk.
export const TEST_AREAS = ['وسط البلد - دسوق (عينة)', 'شارع الجيش - دسوق (عينة)', 'المنشية', 'سيدي سالم', 'شباس', 'كفر الشيخ', 'الشيخ حسن', 'مطوبس'];

const WISH_FIELDS = ['dealType', 'propertyTypes', 'areaNames', 'budgetMax', 'budgetMin'] as const;
type WishField = (typeof WISH_FIELDS)[number];

const same = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) ? JSON.stringify([...a].sort()) === JSON.stringify([...b].sort()) : JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export type Evaluation = {
  sorter: string;
  confusion: Record<PostLabel, Record<PostLabel, number>>;
  accuracy: number;
  wantsBroker: { right: number; of: number };
  fields: Record<WishField, { right: number; of: number }>;
  failed: number;
  misses: string[];
};

export const evaluate = async (sorter: Sorter, posts: readonly TestPost[]): Promise<Evaluation> => {
  const confusion = Object.fromEntries(POST_LABELS.map((want) => [want, Object.fromEntries(POST_LABELS.map((got) => [got, 0]))])) as Evaluation['confusion'];
  const fields = Object.fromEntries(WISH_FIELDS.map((field) => [field, { right: 0, of: 0 }])) as Evaluation['fields'];
  const wantsBroker = { right: 0, of: 0 };
  const misses: string[] = [];
  let right = 0;
  let failed = 0;

  for (const post of posts) {
    let sorted;
    try {
      sorted = await sorter.sort(post.text);
    } catch (error) {
      failed++;
      misses.push(`${post.postId}: failed (${error instanceof Error ? error.message : String(error)})`);
      continue;
    }
    confusion[post.label][sorted.label]++;
    if (sorted.label === post.label) right++;
    else misses.push(`${post.postId}: ${post.label} read as ${sorted.label}`);
    if (post.label !== 'REQUEST') continue;
    wantsBroker.of++;
    if (sorted.wantsBroker === (post.wantsBroker ?? false)) wantsBroker.right++;
    else misses.push(`${post.postId}: wantsBroker ${sorted.wantsBroker}`);
    for (const field of WISH_FIELDS) {
      const want = post.wish?.[field];
      if (want === undefined) continue;
      fields[field].of++;
      const got = sorted.wish?.[field] ?? null;
      if (same(got, want)) fields[field].right++;
      else misses.push(`${post.postId}: ${field} ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
    }
  }
  return { sorter: sorter.id, confusion, accuracy: right / posts.length, wantsBroker, fields, failed, misses };
};

const share = ({ right, of }: { right: number; of: number }) => `${right}/${of}${of ? ` (${Math.round((right / of) * 100)}%)` : ''}`;

export const formatEvaluation = (e: Evaluation) =>
  [
    `sorter ${e.sorter}: label accuracy ${(e.accuracy * 100).toFixed(1)}%${e.failed ? `, ${e.failed} failed` : ''}`,
    `expected \\ got   ${POST_LABELS.map((label) => label.padStart(8)).join('')}`,
    ...POST_LABELS.map((want) => `${want.padEnd(16)}  ${POST_LABELS.map((got) => String(e.confusion[want][got]).padStart(8)).join('')}`),
    `wantsBroker ${share(e.wantsBroker)}; ${WISH_FIELDS.map((field) => `${field} ${share(e.fields[field])}`).join('; ')}`,
    ...e.misses.map((miss) => `  miss ${miss}`),
  ].join('\n');
