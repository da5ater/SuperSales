import { streamed, streamingForm } from 'src/posts/multipart';

// Publishing to the office's Facebook Page through the Graph API. The page id and token are app variables set
// in Settings → Applications; FB_GRAPH_URL points at a stand-in server in verify, and at Facebook when empty.

export const GRAPH_VERSION = 'v26.0';
const GRAPH = 'https://graph.facebook.com';
const GRAPH_VIDEO = 'https://graph-video.facebook.com';
const WEB = 'https://www.facebook.com';

export type FacebookConfig = { pageId: string; token: string; graphUrl: string; videoUrl: string };

export const NOT_CONNECTED = 'صفحة فيسبوك مش متوصلة: حط FB_PAGE_ID و FB_PAGE_TOKEN في إعدادات التطبيق';

// Null when the page is not set up yet.
export const facebookConfig = (env: Readonly<Record<string, string | undefined>>): FacebookConfig | null => {
  const pageId = env.FB_PAGE_ID?.trim();
  const token = env.FB_PAGE_TOKEN?.trim();
  if (!pageId || !token) return null;
  const custom = env.FB_GRAPH_URL?.trim().replace(/\/+$/, '');
  return { pageId, token, graphUrl: `${custom || GRAPH}/${GRAPH_VERSION}`, videoUrl: `${custom || GRAPH_VIDEO}/${GRAPH_VERSION}` };
};

export type Published = { externalPostId: string; url: string };
export type Upload = { filename: string; contentType: string; open: () => Promise<{ stream: ReadableStream<Uint8Array>; size: number | null }> };

type Fetch = typeof fetch;

// Facebook answers errors as { error: { message } } with a 4xx; the message is what Mohamed sees.
const answer = async <T>(response: Response): Promise<T> => {
  const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!response.ok || body.error) throw new Error(`فيسبوك: ${body.error?.message ?? `HTTP ${response.status}`}`);
  return body as T;
};

export const createFacebook = (config: FacebookConfig, fetchImpl: Fetch = fetch) => {
  const post = async <T>(path: string, fields: Record<string, string>) =>
    answer<T>(await fetchImpl(`${config.graphUrl}/${path}`, { method: 'POST', body: new URLSearchParams({ ...fields, access_token: config.token }) }));

  const upload = async <T>(base: string, path: string, fields: Record<string, string>, file: Upload) => {
    const { stream, size } = await file.open();
    const { body, contentType, length } = streamingForm(Object.entries({ ...fields, access_token: config.token }), {
      field: 'source',
      filename: file.filename,
      contentType: file.contentType,
      stream,
      size,
    });
    const headers: Record<string, string> = { 'Content-Type': contentType, ...(length ? { 'Content-Length': String(length) } : {}) };
    return answer<T>(await fetchImpl(`${base}/${path}`, { method: 'POST', headers, ...streamed(body) }));
  };

  // The post's public link; Facebook gives it relative for videos.
  const permalink = async (id: string, fallback: string) => {
    try {
      const { permalink_url: link } = await answer<{ permalink_url?: string }>(
        // The token rides in a header, never in a URL a proxy or log could keep.
        await fetchImpl(`${config.graphUrl}/${id}?fields=permalink_url`, { headers: { Authorization: `OAuth ${config.token}` } }),
      );
      if (!link) return fallback;
      return link.startsWith('/') ? `${WEB}${link}` : link;
    } catch {
      // The post is live; a link we could not read is rebuilt from its id rather than failing the publish.
      return fallback;
    }
  };

  // Up to ten photos as one post: each uploaded unpublished, then one feed post that attaches them. With no photo
  // it is a text post (the market note).
  const publishPhotos = async (photos: readonly Upload[], message: string): Promise<Published> => {
    const ids: string[] = [];
    for (const photo of photos) ids.push((await upload<{ id: string }>(config.graphUrl, `${config.pageId}/photos`, { published: 'false' }, photo)).id);
    const attached = Object.fromEntries(ids.map((id, index) => [`attached_media[${index}]`, JSON.stringify({ media_fbid: id })]));
    const { id } = await post<{ id: string }>(`${config.pageId}/feed`, { message, ...attached });
    return { externalPostId: id, url: await permalink(id, `${WEB}/${id}`) };
  };

  // A vertical short video as a reel: start an upload session, send the bytes to the upload host, then publish.
  const publishReel = async (video: Upload, message: string): Promise<Published> => {
    // The upload host wants the size up front: without it nothing is started on the Page.
    const { stream, size } = await video.open();
    if (!size) {
      await stream.cancel();
      throw new Error('حجم الفيديو مش معروف: ارفعه تاني');
    }
    // A refused start leaves the download unread: closed here rather than left open until collected.
    const { video_id: videoId, upload_url: uploadUrl } = await post<{ video_id: string; upload_url: string }>(`${config.pageId}/video_reels`, {
      upload_phase: 'start',
    }).catch(async (error: unknown) => {
      await stream.cancel();
      throw error;
    });
    await answer(
      await fetchImpl(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `OAuth ${config.token}`,
          offset: '0',
          file_size: String(size),
          'Content-Length': String(size),
          'Content-Type': 'application/octet-stream',
        },
        ...streamed(stream),
      }),
    );
    await post(`${config.pageId}/video_reels`, { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', description: message });
    return { externalPostId: videoId, url: await permalink(videoId, `${WEB}/reel/${videoId}`) };
  };

  // Any other video as a page video post.
  const publishVideo = async (video: Upload, message: string): Promise<Published> => {
    const { id } = await upload<{ id: string }>(config.videoUrl, `${config.pageId}/videos`, { description: message }, video);
    return { externalPostId: id, url: await permalink(id, `${WEB}/${config.pageId}/videos/${id}`) };
  };

  const publishText = (message: string) => publishPhotos([], message);

  return { publishPhotos, publishText, publishReel, publishVideo };
};
