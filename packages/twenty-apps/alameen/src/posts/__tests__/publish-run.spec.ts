import { afterEach, describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { NOT_CONNECTED } from 'src/posts/facebook';
import { publishRevision, handlePublish, isPublishStart, openSized, PUBLISH_TIMEOUT_SECONDS, STALE_PUBLISHING_MS } from 'src/posts/publish-run';

const approval = { listingId: 'offer', updatedAt: '2026-12-10T11:00:00Z' };
const before = '2026-12-10T10:45:00Z';
const after = '2026-12-10T11:00:01Z';
const ENV = { FB_PAGE_ID: '42', FB_PAGE_TOKEN: 'tok', FB_GRAPH_URL: 'http://graph.test' };

// A post and its files as Twenty holds them, and every write the run makes.
const fakeApi = (post: { status: string; postType: string; caption?: string }, media: { id: string; kind: string; stage?: string; shot?: string; updatedAt?: string; visibility?: string }[], claimed = true) => {
  const listing = { id: 'offer', propertyId: 'property', status: 'AVAILABLE', deletedAt: null, updatedAt: before,
    lastConfirmedAt: new Date(Date.now() - 86400000).toISOString(), property: { id: 'property', updatedAt: before, deletedAt: null } };
  const target = post.postType === 'TEXT' ? { listingId: null, listing: null } : { listingId: listing.id, listing };
  const writes: { query: string; data: unknown }[] = [];
  const mediaWrites: unknown[] = [];
  const files = () => media.map((m, index) => ({ listingId: target.listingId, deletedAt: null, updatedAt: before,
    visibility: 'INTERNAL', checksum: m.id, shot: null, stage: 'EDITED', ...m, createdAt: `2026-12-10T10:0${index}:00Z`,
    file: [{ fileId: m.id, label: `${m.id}.${m.kind === 'VIDEO' ? 'mp4' : 'jpg'}`, url: `http://server.test/file/${m.id}?token=t` }] }));
  const row = { id: 'post-1', caption: 'كلام', updatedAt: approval.updatedAt, ...target, ...post };
  const publishError = `review:${publishRevision(row, files())}:stamp`;
  const api = {
    readWhereIn: vi.fn(async () => [{ ...row, publishError }]),
    readAll: vi.fn(async () => files()),
    gql: vi.fn(async (query: string, variables: { data: unknown }) => {
      // The run's claim on the post, then its settling write.
      if (query.includes('publishStartedAt: { is: NULL }')) return { updatePosts: claimed ? [{ id: 'post-1' }] : [] };
      writes.push({ query, data: variables.data });
      return { updatePosts: [{ id: 'post-1' }] };
    }),
    updateByValue: vi.fn(async (_s: string, _p: string, changes: { id: string }[], data: () => unknown) => {
      mediaWrites.push(...changes.map((c) => ({ id: c.id, ...(data() as object) })));
      return changes.length;
    }),
  } as unknown as Api;
  return { api, writes, mediaWrites, listing };
};

// Twenty's file downloads (openFile uses the global fetch) and the Graph API on one fake.
const fakeNetwork = (graph: (url: string) => object | [number, object]) => {
  vi.stubEnv('TWENTY_API_URL', 'http://server.test');
  const graphCalls: string[] = [];
  const graphFetch = (async (input: string | URL, init: RequestInit = {}) => {
    if (init.body instanceof ReadableStream) await new Response(init.body).text();
    graphCalls.push(String(input).split('?')[0]);
    const answer = graph(String(input));
    const [status, json] = Array.isArray(answer) ? answer : [200, answer];
    return new Response(JSON.stringify(json), { status });
  }) as typeof fetch;
  vi.stubGlobal('fetch', async (input: string | URL) => new Response(`bytes of ${String(input)}`, { headers: { 'content-length': '20' } }));
  return { graphFetch, graphCalls };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('handlePublish', () => {
  it.each(['withdraw', 'relink'])('stops before the feed when an offer changes during upload: %s', async (change) => {
    const { api, writes, mediaWrites, listing } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'p1', kind: 'PHOTO' }]);
    const { graphFetch, graphCalls } = fakeNetwork(() => {
      if (change === 'withdraw') listing.status = 'WITHDRAWN';
      else listing.propertyId = 'replacement';
      return { id: 'ph' };
    });
    expect(await handlePublish(api, 'post-1', ENV, graphFetch)).toMatchObject({ outcome: 'failed' });
    expect(graphCalls).toEqual([expect.stringMatching(/\/photos$/)]);
    expect(writes[0].data).toMatchObject({ status: 'DRAFT' });
    expect(mediaWrites).toEqual([]);
  });

  it('rejects an available offer relinked before the worker started', async () => {
    const { api, listing } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'p1', kind: 'PHOTO' }]);
    Object.assign(listing, { propertyId: 'replacement', updatedAt: after });
    const { graphFetch, graphCalls } = fakeNetwork(() => ({}));
    expect(await handlePublish(api, 'post-1', ENV, graphFetch, approval)).toMatchObject({ outcome: 'failed' });
    expect(graphCalls).toEqual([]);
  });

  it.each([{ shot: 'PAPERS' }, { stage: 'RAW' }, { visibility: 'PRIVATE' }, { updatedAt: after }, { updatedAt: approval.updatedAt }])(
    'blocks an unsafe attachment before opening it: %o', async (change) => {
      const { api, mediaWrites } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'p1', kind: 'PHOTO', ...change }]);
      const { graphFetch, graphCalls } = fakeNetwork(() => ({}));
      const download = vi.spyOn(globalThis, 'fetch');
      expect(await handlePublish(api, 'post-1', ENV, graphFetch, approval)).toMatchObject({ outcome: 'failed' });
      expect(download).not.toHaveBeenCalled();
      expect(graphCalls).toEqual([]);
      expect(mediaWrites).toEqual([]);
    },
  );

  it('stops a reel after the session starts when the edited file becomes internal', async () => {
    const video = { id: 'v1', kind: 'VIDEO', visibility: 'PUBLIC' };
    const { api, mediaWrites } = fakeApi({ status: 'PUBLISHING', postType: 'REEL' }, [video]);
    const { graphFetch, graphCalls } = fakeNetwork(() => {
      video.visibility = 'INTERNAL';
      return { video_id: 'v', upload_url: 'http://graph.test/upload/v' };
    });
    expect(await handlePublish(api, 'post-1', ENV, graphFetch, approval)).toMatchObject({ outcome: 'failed' });
    expect(graphCalls).toEqual([expect.stringMatching(/video_reels$/)]);
    expect(mediaWrites).toEqual([]);
  });

  it('records a completed post without exposing a replacement file', async () => {
    const photo = { id: 'p1', kind: 'PHOTO', updatedAt: before };
    const { api, mediaWrites } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [photo]);
    const { graphFetch } = fakeNetwork(url => {
      if (url.endsWith('/feed')) photo.updatedAt = after;
      return { id: 'ph' };
    });
    expect(await handlePublish(api, 'post-1', ENV, graphFetch, approval)).toMatchObject({ outcome: 'published', flipError: expect.any(String) });
    expect(mediaWrites).toEqual([]);
  });

  it.each([
    { lastConfirmedAt: new Date(Date.now() - 31 * 86400000).toISOString() },
    { lastConfirmedAt: new Date(Date.now() + 86400000).toISOString() },
    { property: { id: 'property', deletedAt: before } }, { property: null }, { deletedAt: before },
  ])('refuses stale, future or deleted targets before reading files: %o', async (change) => {
    const { api, listing } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'm', kind: 'PHOTO' }]);
    Object.assign(listing, change);
    const { graphFetch, graphCalls } = fakeNetwork(() => ({}));
    expect(await handlePublish(api, 'post-1', ENV, graphFetch, approval)).toMatchObject({ outcome: 'failed' });
    expect(api.readAll).not.toHaveBeenCalled();
    expect(graphCalls).toEqual([]);
  });

  it.each(['relink', 'replacement', 'revocation', 'price edit', 'property edit'])('rejects %s between review and trigger even before the queue timestamp', async change => {
    const photo = { id: 'm', kind: 'PHOTO', visibility: 'PUBLIC' };
    const { api, listing } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [photo]);
    if (change === 'relink') listing.propertyId = listing.property.id = 'elsewhere';
    else if (change === 'replacement') photo.id = 'replacement';
    else if (change === 'price edit') listing.updatedAt = '2026-12-10T10:59:58Z';
    else if (change === 'property edit') listing.property.updatedAt = after;
    else photo.visibility = 'INTERNAL';
    const { graphFetch, graphCalls } = fakeNetwork(() => ({}));
    expect(await handlePublish(api, 'post-1', ENV, graphFetch, approval)).toMatchObject({ outcome: 'failed' });
    expect(graphCalls).toEqual([]);
  });

  it('never uploads for a withdrawn offer', async () => {
    const { api, listing } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'p1', kind: 'PHOTO' }]);
    listing.status = 'WITHDRAWN';
    const { graphFetch, graphCalls } = fakeNetwork(() => ({}));
    expect(await handlePublish(api, 'post-1', ENV, graphFetch)).toMatchObject({ outcome: 'failed' });
    expect(graphCalls).toEqual([]);
    expect(api.readAll).not.toHaveBeenCalled();
  });

  it('posts the photos, records the link and makes the files published and public', async () => {
    const { api, writes, mediaWrites } = fakeApi({ status: 'PUBLISHING', postType: 'CAROUSEL' }, [{ id: 'p1', kind: 'PHOTO' }, { id: 'p2', kind: 'PHOTO' }]);
    const { graphFetch, graphCalls } = fakeNetwork((url) => (url.includes('/feed') ? { id: '42_1' } : url.includes('/photos') ? { id: 'ph' } : { permalink_url: 'https://www.facebook.com/42/posts/1' }));

    expect(await handlePublish(api, 'post-1', ENV, graphFetch)).toMatchObject({ outcome: 'published', url: 'https://www.facebook.com/42/posts/1' });
    expect(graphCalls.filter((url) => url.endsWith('/photos'))).toHaveLength(2);
    expect(writes).toHaveLength(1);
    expect(writes[0].query).toContain('status: { eq: PUBLISHING }');
    expect(writes[0].data).toMatchObject({ status: 'PUBLISHED', publishError: null, externalPostId: '42_1', url: { primaryLinkUrl: 'https://www.facebook.com/42/posts/1' } });
    expect(mediaWrites).toEqual([
      { id: 'p1', stage: 'PUBLISHED', visibility: 'PUBLIC' },
      { id: 'p2', stage: 'PUBLISHED', visibility: 'PUBLIC' },
    ]);
  });

  it('posts a text post (the market note) to the feed with no files', async () => {
    const { api, writes, mediaWrites } = fakeApi({ status: 'PUBLISHING', postType: 'TEXT', caption: 'نوت السوق' }, []);
    const bodies: string[] = [];
    const { graphFetch, graphCalls } = fakeNetwork((url) => (url.includes('/feed') ? { id: '42_7' } : { permalink_url: 'https://www.facebook.com/42/posts/7' }));
    const spy = (async (input: string | URL, init?: RequestInit) => {
      if (typeof init?.body === 'string' || init?.body instanceof URLSearchParams) bodies.push(String(init.body));
      return graphFetch(input, init);
    }) as typeof fetch;

    expect(await handlePublish(api, 'post-1', ENV, spy)).toMatchObject({ outcome: 'published', media: 0 });
    expect(graphCalls.filter((url) => url.endsWith('/photos'))).toHaveLength(0);
    expect(graphCalls.some((url) => url.endsWith('/42/feed'))).toBe(true);
    expect(bodies.join(' ')).not.toContain('attached_media');
    expect(writes[0].data).toMatchObject({ status: 'PUBLISHED', externalPostId: '42_7' });
    expect(mediaWrites).toEqual([]);
  });

  it('sends an empty text post back to a draft instead of posting nothing', async () => {
    const { api, writes } = fakeApi({ status: 'PUBLISHING', postType: 'TEXT', caption: '  ' }, []);
    const { graphFetch, graphCalls } = fakeNetwork(() => ({}));
    expect(await handlePublish(api, 'post-1', ENV, graphFetch)).toMatchObject({ outcome: 'failed', reason: 'البوست ده مفيهوش كلام' });
    expect(graphCalls).toEqual([]);
    expect(writes[0].data).toMatchObject({ status: 'DRAFT', publishError: 'البوست ده مفيهوش كلام' });
  });

  it('sends a text post with files on it back to a draft rather than dropping the files', async () => {
    const { api, writes } = fakeApi({ status: 'PUBLISHING', postType: 'TEXT', caption: 'نوت السوق' }, [{ id: 'p1', kind: 'PHOTO' }]);
    const { graphFetch, graphCalls } = fakeNetwork(() => ({}));
    expect(await handlePublish(api, 'post-1', ENV, graphFetch)).toMatchObject({ outcome: 'failed' });
    expect(graphCalls).toEqual([]);
    expect(writes[0].data).toMatchObject({ status: 'DRAFT', publishError: 'بوست الكلام ده عليه ملفات: شيلها أو غيّر شكل البوست' });
  });

  it('sends a reel with its size', async () => {
    const { api } = fakeApi({ status: 'PUBLISHING', postType: 'REEL' }, [{ id: 'v1', kind: 'VIDEO' }]);
    const sizes: string[] = [];
    const { graphFetch } = fakeNetwork((url) => (url.includes('upload') ? { success: true } : { video_id: 'v', upload_url: 'http://graph.test/upload/v', permalink_url: '/reel/v' }));
    const spy = vi.fn(graphFetch);
    await handlePublish(api, 'post-1', ENV, (async (input: string | URL, init?: RequestInit) => {
      sizes.push(new Headers(init?.headers).get('file_size') ?? '');
      return spy(input, init);
    }) as typeof fetch);
    expect(sizes).toContain('20');
  });

  it('puts the post back to a draft with the reason when Facebook refuses, and touches no file', async () => {
    const { api, writes, mediaWrites } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'p1', kind: 'PHOTO' }]);
    const { graphFetch } = fakeNetwork(() => [400, { error: { message: 'Session has expired' } }]);

    expect(await handlePublish(api, 'post-1', ENV, graphFetch)).toMatchObject({ outcome: 'failed' });
    expect(writes[0].data).toEqual({ status: 'DRAFT', publishError: 'فيسبوك: Session has expired', publishStartedAt: null });
    expect(mediaWrites).toEqual([]);
  });

  it('says the page is not connected, and skips a post that is not being published', async () => {
    const notConnected = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'p1', kind: 'PHOTO' }]);
    expect(await handlePublish(notConnected.api, 'post-1', {})).toMatchObject({ outcome: 'failed', reason: NOT_CONNECTED });

    const draft = fakeApi({ status: 'DRAFT', postType: 'PHOTO' }, []);
    expect(await handlePublish(draft.api, 'post-1', ENV)).toMatchObject({ outcome: 'skip' });
    expect(draft.writes).toEqual([]);
  });

  it('records a post that went live even when flipping its files fails', async () => {
    const { api, writes } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'p1', kind: 'PHOTO' }]);
    (api.updateByValue as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('db down'));
    const { graphFetch } = fakeNetwork((url) => (url.includes('/feed') ? { id: '42_1' } : { id: 'ph', permalink_url: 'https://www.facebook.com/42/posts/1' }));

    expect(await handlePublish(api, 'post-1', ENV, graphFetch)).toMatchObject({ outcome: 'published', flipError: 'Error: db down' });
    expect(writes[0].data).toMatchObject({ status: 'PUBLISHED', externalPostId: '42_1', publishStartedAt: null });
  });

  it('leaves the original approval retryable on a media timeout', async () => {
    const { api } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'p1', kind: 'PHOTO' }]);
    (api.readAll as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('timeout'));
    const { graphFetch, graphCalls } = fakeNetwork(() => ({ id: '42_1' }));
    await expect(handlePublish(api, 'post-1', ENV, graphFetch, approval)).rejects.toThrow('timeout');
    expect(api.gql).not.toHaveBeenCalled();
    expect(graphCalls).toEqual([]);
    expect(await handlePublish(api, 'post-1', ENV, graphFetch, approval)).toMatchObject({ outcome: 'published' });
    expect(graphCalls.filter(url => url.endsWith('/feed'))).toHaveLength(1);
  });

  it('never claims or cancels a newer approval on a stale trigger', async () => {
    const { api } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, []);
    const { graphFetch, graphCalls } = fakeNetwork(() => ({}));
    expect(await handlePublish(api, 'post-1', ENV, graphFetch, { ...approval, updatedAt: before })).toMatchObject({ outcome: 'skip' });
    expect(api.gql).not.toHaveBeenCalled();
    expect(graphCalls).toEqual([]);
  });

  it('sends nothing when another run of the same publish claimed the post', async () => {
    const { api, writes, mediaWrites } = fakeApi({ status: 'PUBLISHING', postType: 'PHOTO' }, [{ id: 'p1', kind: 'PHOTO' }], false);
    const { graphFetch, graphCalls } = fakeNetwork(() => ({ id: 'x' }));

    expect(await handlePublish(api, 'post-1', ENV, graphFetch)).toMatchObject({ outcome: 'skip', reason: 'claimed by another run' });
    expect(graphCalls).toEqual([]);
    expect(writes).toEqual([]);
    expect(mediaWrites).toEqual([]);
  });
});

describe('isPublishStart', () => {
  it('starts only on a move from draft to publishing', () => {
    expect(isPublishStart('DRAFT', 'PUBLISHING')).toBe(true);
    // The run's own writes, a replay, or a hand edit of a published post.
    expect(isPublishStart('PUBLISHING', 'PUBLISHING')).toBe(false);
    expect(isPublishStart('PUBLISHING', 'DRAFT')).toBe(false);
    expect(isPublishStart('PUBLISHED', 'PUBLISHING')).toBe(false);
    expect(isPublishStart(undefined, 'PUBLISHING')).toBe(false);
  });

  it('calls a publish stale only once no run can still be sending it', () => {
    expect(STALE_PUBLISHING_MS).toBeGreaterThan(PUBLISH_TIMEOUT_SECONDS * 1000);
  });
});

describe('openSized', () => {
  it('counts the bytes of a file served without a length, then opens it again to send', async () => {
    vi.stubEnv('TWENTY_API_URL', 'http://server.test');
    let opens = 0;
    vi.stubGlobal('fetch', async () => {
      opens++;
      return new Response(new Response('twelve bytes').body);
    });
    const { stream, size } = await openSized('http://server.test/file/v?token=t');
    expect(size).toBe(12);
    expect(await new Response(stream).text()).toBe('twelve bytes');
    expect(opens).toBe(2);
  });
});
