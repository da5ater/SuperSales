import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { posts } from 'src/command-center/modules/posts.module';
import { readQueue } from 'src/decisions/io';
import { type Mark } from 'src/decisions/queue';
import { PAGE_COMMENT, uid } from 'src/ids';

const question = {
  id: uid('pageComment.123.456_789'), pageKey: '123', postKey: '123_456', commentKey: '456_789',
  status: 'RECEIVED', commentText: 'بكام؟', occurredAt: '2026-01-01T10:20:30Z', updatedAt: '2026-01-01T10:21:30Z',
};
const published = { id: 'post', channel: 'FB_PAGE', status: 'PUBLISHED', externalPostId: '123_456', listing: { id: 'a', name: 'عرض النيل' } };
const view = (publications: object[], comments: object[] = [question], restricted = false, marks: Mark[] = []) => {
  const api = {
    readAll: vi.fn(async (object: string) => object === 'pageComments' ? comments : []),
    readWhereIn: vi.fn(async (object: string) => object === 'posts' ? publications : object === 'decisionMarks' ? marks : []),
  };
  const viewer = { canRead: (id: string) => !restricted || id !== PAGE_COMMENT.object, canReadField: () => true, canUpdate: () => true, canUpdateField: () => true };
  return { api, queue: readQueue(api as unknown as Api, [posts], viewer, new Date()) };
};

beforeEach(() => { vi.stubEnv('FB_PAGE_ID', '123'); });
afterEach(() => vi.unstubAllEnvs());

describe('Today Page questions', () => {
  it('uses the full published Page key and links the original question without disclosing money or enabling approval', async () => {
    const { api, queue } = view([published]);
    const { items } = await queue;
    expect(items).toMatchObject([{
      line: expect.stringContaining('بكام؟'), detail: expect.stringContaining('عرض النيل'), open: { subject: 'post', id: 'post' },
      commentUrl: 'https://www.facebook.com/123/posts/456?comment_id=789', approveLabel: null, money: { amount: null },
    }]);
    expect(items[0].detail).toContain('123_456');
    expect(items[0].detail).toContain('١٢:٢٠:٣٠');
    expect(items[0].version).not.toContain('بكام');
    expect(api.readWhereIn).toHaveBeenCalledWith('posts', 'id externalPostId status channel listing { id name }', 'externalPostId', ['123_456'], expect.stringContaining('PUBLISHED'));
  });

  it('offers configured review only for a single matched original visible to this seat', async () => {
    vi.stubEnv('FB_COMMENTS_APP_ID', '456');
    const [item] = (await view([published]).queue).items;
    expect(item.pageReview).toBeTruthy();
    expect(item.trialReply).toBeUndefined();
    expect((await view([published], [question], true).queue).items).toEqual([]);
    expect((await view([published, published]).queue).items[0].pageReview).toBeUndefined();
    expect((await view([published], [{ ...question, status: 'RECHECK' }]).queue).items[0].pageReview).toBeUndefined();
    expect((await view([{ ...published, updatedAt: 'changed' }]).queue).items[0].pageReview).not.toBe(item.pageReview);
  });

  it('shows a known author only on the original question', async () => {
    const named = { ...question, authorName: 'سارة' };
    const detail = async (row: object) => (await view([published], [row]).queue).items[0].detail;
    expect(await detail(named)).toContain('سارة');
    expect(await detail({ ...named, status: 'RECHECK' })).not.toContain('سارة');
  });

  it('re-resolves reviewed mappings and invalidates a skip when the listing changes', async () => {
    const versions = [];
    for (const matches of [[], [published], [{ ...published, listing: { ...published.listing, id: 'b' } }]]) {
      versions.push((await view(matches).queue).items[0].version);
    }
    expect(new Set(versions).size).toBe(3);
  });

  it('keeps a skipped edit hidden on replay and brings the redacted question back on the next edit', async () => {
    const edit = { ...question, status: 'RECHECK', commentText: null };
    const [item] = (await view([published], [edit]).queue).items;
    const marks: Mark[] = [{ name: item.key, action: 'SKIPPED', until: null, version: item.version }];
    const queue = (comment: object) => view([published], [comment], false, marks).queue;
    expect((await queue(edit)).items).toEqual([]);
    const next = { ...edit, occurredAt: '2026-01-01T10:22:30Z' };
    expect((await queue(next)).items).toMatchObject([{ key: item.key, line: expect.stringContaining('اتغيّر') }]);
    expect((await queue({ ...next, status: 'REMOVED' })).items).toEqual([]);
  });

  it('never guesses from another Page, a suffix, a group, a draft, a missing listing or conflicting rows', async () => {
    for (const matches of [
      [{ ...published, externalPostId: '321_456' }], [{ ...published, externalPostId: '456' }],
      [{ ...published, channel: 'FB_GROUP' }], [{ ...published, status: 'DRAFT' }], [{ ...published, listing: null }],
      [published, { ...published, listing: { id: 'b', name: 'wrong' } }],
    ]) {
      const [item] = (await view(matches).queue).items;
      expect(item.detail).toMatch(/مفيش بوست|مش مربوط|أكتر من بوست/);
      expect(item.detail).not.toMatch(/النيل|wrong/);
    }
  });

  it('hides other Pages, malformed records, removals and edited text even if the read returns stale fields', async () => {
    const comments = ['321', '123'].map((pageKey) => ({ ...question, pageKey, status: 'RECHECK' }));
    const { items } = await view([published], [...comments, { ...question, status: 'REMOVED' }, { ...question, postKey: '123_4?x' }, { ...question, id: 'other' }]).queue;
    expect(items).toHaveLength(1);
    expect(items[0].line).toContain('اتغيّر');
    expect(JSON.stringify(items)).not.toContain('بكام');
  });

  it('does not query comments for a restricted seat or without a valid selected Page', async () => {
    for (const restricted of [true, false]) {
      if (!restricted) vi.stubEnv('FB_PAGE_ID', '');
      const { api, queue } = view([published], [question], restricted);
      expect((await queue).items).toEqual([]);
      expect(api.readAll.mock.calls.flat()).not.toContain('pageComments');
    }
  });
});

it('keeps the trial review through receipt writes only for the same question and unchanged publication and listing', async () => {
  vi.stubEnv('FB_GRAPH_URL', 'http://127.0.0.1:4200');
  vi.stubEnv('TEST_CONNECTION_ORIGIN', 'http://127.0.0.1:4200');
  const card = async (comment = question, post: object = published) => (await view([post], [comment]).queue).items[0];
  const original = await card();
  const claimed = await card({ ...question, updatedAt: '2026-01-01T10:25:00Z' });
  expect(claimed.trialReviewKey).toBeTruthy();
  expect(claimed.trialReviewKey).toBe(original.trialReviewKey);
  expect(claimed.version).not.toBe(original.version);
  for (const changed of [
    await card({ ...question, status: 'RECHECK' }),
    await card({ ...question, commentText: 'لسه متاحة؟' }),
    await card({ ...question, id: uid('pageComment.123.456_790'), commentKey: '456_790' }),
    await card({ ...question, occurredAt: '2026-01-01T11:00:00Z' }),
    await card(question, { ...published, updatedAt: 'new-caption' }),
    await card(question, { ...published, id: 'other-post' }),
    await card(question, { ...published, listing: { ...published.listing, id: 'other-listing' } }),
    await card(question, { ...published, listing: { ...published.listing, updatedAt: 'new-price' } }),
  ]) expect(changed.trialReviewKey).not.toBe(original.trialReviewKey);
});
