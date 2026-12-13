// POST /s/group-posts (B15, #77): posts from one Facebook group come in, the group is made once and each post is
// stored once. The watcher (a later slice) calls this; for now anyone with the workspace's key can. The body is
// checked here, at the edge, and nothing after trusts it less: every id comes from the group's link or Facebook's
// post id, so sending the same body twice creates nothing the second time.
import { uid } from 'src/ids';
import { createOnce, type createApi, WITH_DELETED } from 'src/jobs/api';

type Api = ReturnType<typeof createApi>;

export const MAX_POSTS = 500;
const MAX_TEXT = 20_000;

export type IngestPost = { postId: string; text: string; postedAt: string; authorLink: string | null };
export type IngestBody = { group: { url: string; name: string | null }; posts: IngestPost[] };

const httpUrl = (value: unknown): URL | null => {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
};

// One spelling per group: https, www.facebook.com for every Facebook host, no query, no trailing slash.
export const normalizeGroupUrl = (url: URL) => {
  const host = /(^|\.)facebook\.com$/i.test(url.hostname) ? 'www.facebook.com' : url.hostname.toLowerCase();
  return `https://${host}${url.pathname.replace(/\/+$/, '')}`;
};

export const groupId = (url: string) => uid(`group.${url}`);
export const groupPostId = (postId: string) => uid(`groupPost.${postId}`);
// A post's own page on Facebook, the only link we keep to it.
export const postUrl = (groupUrl: string | null | undefined, postId: string) => (groupUrl ? `${groupUrl.replace(/\/+$/, '')}/posts/${postId}` : null);

// The post's first line, short: the row's name until it is sorted.
export const excerpt = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
};

// The body, or why it is refused.
export const parseIngest = (body: unknown, now: Date): IngestBody | { error: string } => {
  if (typeof body !== 'object' || body === null) return { error: 'body must be { group, posts }' };
  const { group, posts } = body as { group?: unknown; posts?: unknown };
  if (typeof group !== 'object' || group === null) return { error: 'group must be { link, name? }' };
  const { link, name } = group as { link?: unknown; name?: unknown };
  const url = httpUrl(link);
  if (!url) return { error: 'group.link must be a link' };
  if (name !== undefined && name !== null && (typeof name !== 'string' || name.length > 200)) return { error: 'group.name must be text' };
  if (!Array.isArray(posts) || posts.length === 0 || posts.length > MAX_POSTS) return { error: `posts must be a list of 1 to ${MAX_POSTS}` };

  const parsed: IngestPost[] = [];
  for (const [index, post] of posts.entries()) {
    const { postId, text, postedAt, authorLink } = (post ?? {}) as Record<string, unknown>;
    if (typeof postId !== 'string' || !/^[\w.:-]{1,100}$/.test(postId)) return { error: `posts[${index}].postId must be Facebook's post id` };
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) return { error: `posts[${index}].text must be the post's text` };
    if (postedAt !== undefined && postedAt !== null && (typeof postedAt !== 'string' || Number.isNaN(Date.parse(postedAt)))) return { error: `posts[${index}].postedAt must be a date` };
    const author = authorLink === undefined || authorLink === null || authorLink === '' ? null : httpUrl(authorLink);
    if (authorLink && !author) return { error: `posts[${index}].authorLink must be a link` };
    parsed.push({
      postId,
      text: text.trim(),
      // A post with no time is taken as posted when it reached us.
      postedAt: new Date(typeof postedAt === 'string' ? postedAt : now).toISOString(),
      authorLink: author ? author.toString() : null,
    });
  }
  // A post sent twice in one body is one post.
  const unique = [...new Map(parsed.map((p) => [p.postId, p])).values()];
  return { group: { url: normalizeGroupUrl(url), name: typeof name === 'string' && name.trim() ? name.trim() : null }, posts: unique };
};

export const postRows = (body: IngestBody, group: string) =>
  body.posts.map((post) => ({
    id: groupPostId(post.postId),
    name: excerpt(post.text),
    postId: post.postId,
    groupId: group,
    text: post.text,
    postedAt: post.postedAt,
    ...(post.authorLink ? { authorLink: { primaryLinkUrl: post.authorLink } } : {}),
  }));

export type IngestResult = { created: number; skipped: number; groupTrashed?: true } | { error: string };

export const runIngest = async (api: Api, raw: unknown, now = new Date()): Promise<IngestResult> => {
  const body = parseIngest(raw, now);
  if ('error' in body) return body;
  // A group someone made by hand with this link is that group; else the one whose id comes from the link.
  const filter = `{ url: { primaryLinkUrl: { eq: ${JSON.stringify(body.group.url)} } }, ${WITH_DELETED} }`;
  const found = await api.readAll<{ id: string; deletedAt: string | null }>('groups', 'id deletedAt', filter);
  // Found only in the trash: Mohamed removed the group, so none of its posts are kept.
  if (found.length && found.every((g) => g.deletedAt)) return { created: 0, skipped: body.posts.length, groupTrashed: true };
  const live = found.find((g) => !g.deletedAt);
  const group = live?.id ?? groupId(body.group.url);
  const groupRow = { id: group, name: body.group.name ?? body.group.url, url: { primaryLinkUrl: body.group.url } };
  if (!live) await createOnce(api, 'Group', 'Groups', [groupRow]);
  const rows = postRows(body, group);
  const created = await createOnce(api, 'GroupPost', 'GroupPosts', rows);
  return { created, skipped: rows.length - created };
};
