import { afterEach, describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { draftDetail, POSTS_DECISIONS } from 'src/command-center/posts/decisions';
import { NOT_CONNECTED } from 'src/posts/facebook';

const approve = POSTS_DECISIONS['post.ready'].approve!.run;
const NOW = new Date('2026-12-10T12:00:00Z');

// The post as approve reads it (a draft, or a publish stale or still running) and every status it writes.
// `taken`: another click already moved the stale post, so the guarded move back to DRAFT finds nothing.
const fakeApi = (status: string, stale: boolean, media = [{ id: 'm1' }], taken = false, postType = 'PHOTO') => {
  const listing = { id: 'offer', updatedAt: '2026-12-10T10:00:00Z', propertyId: 'property', status: 'AVAILABLE', deletedAt: null, property: { id: 'property', updatedAt: '2026-12-10T09:00:00Z', deletedAt: null }, lastConfirmedAt: NOW.toISOString() };
  const target = postType === 'TEXT' ? { listingId: null, listing: null } : { listingId: listing.id, listing };
  const moves: string[] = [];
  const api = {
    readWhereIn: vi.fn(async () => media.map(item => ({ ...item, postId: 'post-1' }))),
    readAll: vi.fn(async (object: string) =>
      object === 'medias' ? media : status === 'DRAFT' || (status === 'PUBLISHING' && stale) ? [{ id: 'post-1', postType, ...target, status, createdAt: NOW.toISOString(), updatedAt: '2026-12-10T11:00:00Z' }] : [],
    ),
    gql: vi.fn(async (query: string, variables: { id?: string; data: { status: string } }) => {
      if (query.includes('updatePosts(')) {
        // The millisecond read, as a range: Postgres keeps microseconds the read loses.
        expect(query).toContain('{ updatedAt: { gte: "2026-12-10T11:00:00.000Z" } }, { updatedAt: { lt: "2026-12-10T11:00:00.001Z" } }');
        if (taken) return { updatePosts: [] };
        moves.push(variables.data.status);
        expect(query).toContain('publishError: { in: ["review:');
        return { updatePosts: [{ id: 'post-1', updatedAt: '2026-12-10T11:00:00Z' }] };
      }
      expect(query).toContain('updatePost(id: $id');
      moves.push(variables.data.status);
      return { updatePost: { id: variables.id } };
    }),
  } as unknown as Api;
  return { api, moves, listing };
};

afterEach(() => vi.unstubAllEnvs());

describe('post.ready approve', () => {
  it('does not queue a withdrawn offer', async () => {
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    const { api, listing, moves } = fakeApi('DRAFT', false);
    listing.status = 'WITHDRAWN';
    expect(await approve(api, 'post-1', NOW)).not.toBe(true);
    expect(moves).toEqual([]);
  });

  it('rejects a changed selection after Today rendered the original files', async () => {
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    const media = [{ id: 'm1', updatedAt: '2026-12-10T10:45:00Z' }];
    const { api, moves } = fakeApi('DRAFT', false, media);
    const [seen] = await POSTS_DECISIONS['post.ready'].read(api, NOW);
    media[0].updatedAt = '2026-12-10T10:50:00Z';
    expect(await approve(api, 'post-1', NOW, seen)).not.toBe(true);
    expect(moves).toEqual([]);
  });

  it.each(['asking price', 'size'])('requires a fresh review after an edit to %s', async field => {
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    const { api, moves, listing } = fakeApi('DRAFT', false);
    const [seen] = await POSTS_DECISIONS['post.ready'].read(api, NOW);
    const updatedAt = '2026-12-10T10:50:00Z';
    if (field === 'asking price') Object.assign(listing, { updatedAt, askingPrice: { amountMicros: '5000000', currencyCode: 'EGP' } });
    else Object.assign(listing.property, { updatedAt, sizeM2: 95 });
    expect(await approve(api, 'post-1', NOW, seen)).not.toBe(true);
    expect(moves).toEqual([]);
  });

  it('does not replace an edited draft after queue validation', async () => {
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    const { api, moves } = fakeApi('DRAFT', false, [{ id: 'm1' }], true);
    expect(await approve(api, 'post-1', NOW)).toBe(false);
    expect(moves).toEqual([]);
  });

  it('moves a draft to publishing', async () => {
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    const { api, moves } = fakeApi('DRAFT', false);
    expect(await approve(api, 'post-1', NOW)).toBe(true);
    expect(moves).toEqual(['PUBLISHING']);
  });

  it('sends a dead publish back through draft, so the publish function starts again', async () => {
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    const { api, moves } = fakeApi('PUBLISHING', true);
    expect(await approve(api, 'post-1', NOW)).toBe(true);
    expect(moves).toEqual(['DRAFT', 'PUBLISHING']);
  });

  it('lets only one of two clicks on a stale row go on', async () => {
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    const { api, moves } = fakeApi('PUBLISHING', true, [{ id: 'm1' }], true);
    expect(await approve(api, 'post-1', NOW)).toBe(false);
    expect(moves).toEqual([]);
  });

  it('leaves a publish still running alone', async () => {
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    const { api, moves } = fakeApi('PUBLISHING', false);
    expect(await approve(api, 'post-1', NOW)).toBe(false);
    expect(moves).toEqual([]);
  });

  it('answers at the click when the page is not connected or the post has no files', async () => {
    vi.stubEnv('FB_PAGE_ID', '');
    expect(await approve(fakeApi('DRAFT', false).api, 'post-1', NOW)).toBe(NOT_CONNECTED);
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    expect(await approve(fakeApi('DRAFT', false, []).api, 'post-1', NOW)).toBe('البوست ده مفيهوش ملفات');
  });

  it('publishes a text post (the market note) that has no files', async () => {
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    const { api, moves } = fakeApi('DRAFT', false, [], false, 'TEXT');
    expect(await approve(api, 'post-1', NOW)).toBe(true);
    expect(moves).toEqual(['PUBLISHING']);
  });
});

describe('draftDetail', () => {
  it('calls a text post كلام بس and does not warn that it has no files', () => {
    expect(draftDetail({ postType: 'TEXT', status: 'DRAFT', publishError: null }, [])).toBe('كلام بس');
  });

  it('lists the shape, every Facebook problem, a stale warning and the last error', () => {
    const detail = draftDetail({ postType: 'REEL', status: 'PUBLISHING', publishError: 'فيسبوك: x' }, [
      { id: 'v', postId: 'p', updatedAt: '2026-12-10T10:45:00Z', kind: 'VIDEO', durationSeconds: 30, specIssues: 'الفريمات 15 في الثانية: لازم من 24 لـ 60' },
    ]);
    expect(detail).toBe('ريل 30 ثانية · ⚠️ الفريمات 15 في الثانية: لازم من 24 لـ 60 · ⚠️ النشر وقف في النص: بص على الصفحة قبل ما تنشر تاني · ❌ فيسبوك: x');
  });
});
