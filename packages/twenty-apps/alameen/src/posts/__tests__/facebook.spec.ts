import { describe, expect, it } from 'vitest';

import { createFacebook, facebookConfig, GRAPH_VERSION, type Upload } from 'src/posts/facebook';

// Headers as a plain map; forEach, since not every TypeScript lib this runs under types Headers as iterable.
const headerMap = (init?: HeadersInit) => {
  const map: Record<string, string> = {};
  new Headers(init).forEach((value, key) => {
    map[key] = value;
  });
  return map;
};

type Call = { url: string; method: string; headers: Record<string, string>; body: string };

// A stand-in Graph API: answers each call by its path and records what was sent, streamed bodies included.
const fakeGraph = (answers: (url: string) => object | [number, object]) => {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    const body = init.body instanceof ReadableStream ? await new Response(init.body).text() : String(init.body ?? '');
    calls.push({ url, method: init.method ?? 'GET', headers: headerMap(init.headers), body });
    const answer = answers(url);
    const [status, json] = Array.isArray(answer) ? answer : [200, answer];
    return new Response(JSON.stringify(json), { status });
  }) as typeof fetch;
  return { calls, fetchImpl };
};

const file = (name: string, text: string, contentType = 'image/jpeg', size: number | null = text.length): Upload => ({
  filename: name,
  contentType,
  open: async () => ({ stream: new Response(text).body!, size }),
});

const config = facebookConfig({ FB_PAGE_ID: '42', FB_PAGE_TOKEN: 'tok', FB_GRAPH_URL: 'http://fake:9/' })!;

describe('facebookConfig', () => {
  it('is null until the page id and token are set, and defaults to Facebook', () => {
    expect(facebookConfig({})).toBeNull();
    expect(facebookConfig({ FB_PAGE_ID: '42', FB_PAGE_TOKEN: ' ' })).toBeNull();
    expect(facebookConfig({ FB_PAGE_ID: '42', FB_PAGE_TOKEN: 'tok' })).toMatchObject({
      graphUrl: `https://graph.facebook.com/${GRAPH_VERSION}`,
      videoUrl: `https://graph-video.facebook.com/${GRAPH_VERSION}`,
    });
    expect(config.graphUrl).toBe(`http://fake:9/${GRAPH_VERSION}`);
  });
});

describe('createFacebook', () => {
  it('uploads photos unpublished, then posts them as one with the caption', async () => {
    let photo = 0;
    const { calls, fetchImpl } = fakeGraph((url) =>
      url.endsWith('/42/photos') ? { id: `ph${++photo}` } : url.endsWith('/42/feed') ? { id: '42_777' } : { permalink_url: 'https://www.facebook.com/42/posts/777' },
    );
    const result = await createFacebook(config, fetchImpl).publishPhotos([file('a.jpg', 'AAA'), file('b.png', 'BBB', 'image/png')], 'كلام البوست');

    expect(result).toEqual({ externalPostId: '42_777', url: 'https://www.facebook.com/42/posts/777' });
    expect(calls.map((c) => `${c.method} ${c.url.split('?')[0].replace(config.graphUrl, '')}`)).toEqual(['POST /42/photos', 'POST /42/photos', 'POST /42/feed', 'GET /42_777']);
    expect(calls[0].body).toContain('name="published"\r\n\r\nfalse');
    expect(calls[0].body).toContain('filename="a.jpg"\r\nContent-Type: image/jpeg\r\n\r\nAAA');
    expect(calls[0].headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    // A known file size gives the whole body a length, so the upload is not sent in chunks.
    expect(Number(calls[0].headers['content-length'])).toBe(new TextEncoder().encode(calls[0].body).length);
    // The token never rides in a URL.
    expect(calls[3].url).not.toContain('tok');
    expect(calls[3].headers.authorization).toBe('OAuth tok');
    const feed = new URLSearchParams(calls[2].body);
    expect(feed.get('message')).toBe('كلام البوست');
    expect(feed.get('attached_media[0]')).toBe('{"media_fbid":"ph1"}');
    expect(feed.get('attached_media[1]')).toBe('{"media_fbid":"ph2"}');
    expect(feed.get('access_token')).toBe('tok');
  });

  it('publishes a reel in three steps, sending the bytes to the upload host', async () => {
    const { calls, fetchImpl } = fakeGraph((url) =>
      url.includes('/upload/') ? { success: true } : url.endsWith('/42/video_reels') ? { video_id: 'v9', upload_url: 'http://fake:9/upload/v9', success: true } : { permalink_url: '/reel/v9/' },
    );
    const result = await createFacebook(config, fetchImpl).publishReel(file('r.mp4', 'MOVIE', 'video/mp4'), 'ريل');

    expect(result).toEqual({ externalPostId: 'v9', url: 'https://www.facebook.com/reel/v9/' });
    expect(new URLSearchParams(calls[0].body).get('upload_phase')).toBe('start');
    expect(calls[1]).toMatchObject({ url: 'http://fake:9/upload/v9', body: 'MOVIE' });
    expect(calls[1].headers).toMatchObject({ authorization: 'OAuth tok', offset: '0', file_size: '5', 'content-length': '5' });
    expect(Object.fromEntries(new URLSearchParams(calls[2].body))).toMatchObject({ upload_phase: 'finish', video_id: 'v9', video_state: 'PUBLISHED', description: 'ريل' });
  });

  it('starts no reel when the video size is unknown', async () => {
    const { calls, fetchImpl } = fakeGraph(() => ({ video_id: 'v9', upload_url: 'http://fake:9/upload/v9' }));
    await expect(createFacebook(config, fetchImpl).publishReel(file('r.mp4', 'MOVIE', 'video/mp4', null), 'ريل')).rejects.toThrow('حجم الفيديو');
    expect(calls).toEqual([]);
  });

  it('publishes any other video as a page video on the video host', async () => {
    const { calls, fetchImpl } = fakeGraph((url) => (url.endsWith('/42/videos') ? { id: 'vid1' } : [500, {}]));
    const result = await createFacebook(config, fetchImpl).publishVideo(file('w.mp4', 'WIDE', 'video/mp4'), 'فيديو');

    expect(calls[0].url).toBe(`${config.videoUrl}/42/videos`);
    expect(calls[0].body).toContain('name="description"\r\n\r\nفيديو');
    // The link could not be read: rebuilt from the id rather than failing a post that is live.
    expect(result).toEqual({ externalPostId: 'vid1', url: 'https://www.facebook.com/42/videos/vid1' });
  });

  it('fails with Facebook\'s own message', async () => {
    const { fetchImpl } = fakeGraph(() => [400, { error: { message: 'Invalid OAuth access token.' } }]);
    await expect(createFacebook(config, fetchImpl).publishPhotos([file('a.jpg', 'A')], 'x')).rejects.toThrow('فيسبوك: Invalid OAuth access token.');
  });
});
