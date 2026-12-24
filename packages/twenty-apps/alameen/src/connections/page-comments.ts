import { pageFeed } from 'src/connections/page-feed';
import { textRevision } from 'src/vivia/update-guards';
import { uid } from 'src/ids';
import { type createApi, createOnce, WITH_DELETED } from 'src/jobs/api';

type Comment = {
  id: string;
  name: string;
  pageKey: string;
  postKey: string | null;
  commentKey: string;
  occurredAt: string;
  authorName?: string | null;
} & (
  | { status: 'RECEIVED'; commentText: string }
  | { status: 'RECHECK' | 'REMOVED'; commentText: null }
);

type Api = Pick<ReturnType<typeof createApi>, 'readWhereIn' | 'createMany' | 'updateByValueIds'>;
type Row = Record<string, unknown>;
const row = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
const numericId = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d{0,39}$/.test(value);

const parseChange = (pageKey: string, time: unknown, change: unknown): Comment | null => {
  if (!row(change) || change.field !== 'feed' || !row(change.value)) return null;
  const { item, verb, from, message, post_id: post, comment_id: commentKey, created_time: created } = change.value;
  if (item !== 'comment' || typeof verb !== 'string' || !['add', 'edited', 'remove'].includes(verb)) return null;
  if (typeof commentKey !== 'string' || !/^[1-9]\d{0,39}(_[1-9]\d{0,39})?$/.test(commentKey)) return null;
  if (verb !== 'remove' && row(from) && from.id === pageKey) return null;
  if (verb === 'add' && (!row(from) || !numericId(from.id))) return null;
  if (post != null && (typeof post !== 'string' || !post.startsWith(pageKey + '_') || !numericId(post.slice(pageKey.length + 1)))) return null;
  const seconds = verb === 'add' ? created ?? time : time ?? created;
  if (typeof seconds !== 'number' || !Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 253402300799) return null;

  const identity = {
    id: uid('pageComment.' + pageKey + '.' + commentKey),
    name: 'تعليق ' + commentKey,
    pageKey,
    postKey: post ?? null,
    commentKey,
    occurredAt: new Date(seconds * 1000).toISOString(),
  };
  if (verb !== 'add') return { ...identity, status: verb === 'remove' ? 'REMOVED' : 'RECHECK', commentText: null };
  if (!post || typeof message !== 'string' || !message.trim() || message.length > 16000 || message.includes('\0')) return null;
  const authorName = row(from) && typeof from.name === 'string' ? from.name.trim() : '';
  return { ...identity, status: 'RECEIVED', commentText: message,
    ...(authorName && authorName.length <= 200 && !authorName.includes('\0') ? { authorName } : {}) };
};

// A later delivery can invalidate a comment but cannot prove it is current again.
const merge = (previous: Comment, incoming: Comment): Comment => {
  const postKey = previous.postKey || incoming.postKey;
  if (previous.status === 'REMOVED') return { ...previous, postKey };
  if (incoming.status === 'REMOVED') return { ...incoming, postKey };
  if (previous.status === 'RECHECK') {
    const newer = incoming.status === 'RECHECK' && Date.parse(incoming.occurredAt) > Date.parse(previous.occurredAt);
    return { ...(newer ? incoming : previous), postKey };
  }
  if (incoming.status === 'RECHECK') return { ...incoming, postKey };
  if (previous.postKey === incoming.postKey && previous.commentText === incoming.commentText) {
    return !previous.authorName && incoming.authorName ? { ...previous, authorName: incoming.authorName } : previous;
  }
  return { ...previous, status: 'RECHECK', commentText: null, authorName: null };
};

const collectComments = (body: unknown, page: unknown, scope: 'selected' | 'retired') => {
  const comments = new Map<string, Comment>();
  if (!row(body) || body.object !== 'page' || !Array.isArray(body.entry)) return comments;
  for (const entry of body.entry) {
    if (!row(entry) || !numericId(entry.id) || !Array.isArray(entry.changes)) continue;
    if (scope === 'selected' ? entry.id !== page : entry.id === page) continue;
    for (const change of entry.changes) {
      if (scope === 'retired' && row(change) && row(change.value) && change.value.verb === 'add') continue;
      const incoming = parseChange(entry.id, entry.time, change);
      if (!incoming) continue;
      const previous = comments.get(incoming.id);
      comments.set(incoming.id, previous ? merge(previous, incoming) : incoming);
    }
  }
  return comments;
};

export const parseComments = (body: unknown, page: unknown) => collectComments(body, page, 'selected');

export const receiveComments = async (
  api: Api,
  env: Readonly<Record<string, string | undefined>>,
  rawBody: string,
  checkFeed = pageFeed,
) => {
  const page = env.FB_PAGE_ID?.trim();
  const body: unknown = JSON.parse(rawBody);
  const retired = collectComments(body, page, 'retired');
  if (retired.size) await invalidateExistingPageComments(api, retired, false);
  const comments = parseComments(body, page);
  if (!comments.size) return { ok: true };
  const changes = [...comments.values()];
  const invalidations = changes.filter((change) => change.status !== 'RECEIVED');
  if (invalidations.length) await store(api, invalidations);
  const adds = changes.filter((change) => change.status === 'RECEIVED');
  if (adds.length) {
    const feed = await checkFeed(env);
    if (feed.state !== 'subscribed' || feed.pageId !== page || feed.appId !== env.FB_COMMENTS_APP_ID?.trim()) {
      throw new Error('Page feed unavailable');
    }
    await store(api, adds);
  }
  return { ok: true };
};

const store = async (api: Api, rows: Comment[]) => {
  if (await createOnce(api, 'PageComment', 'PageComments', rows) === rows.length) return;
  await invalidateExistingPageComments(api, new Map(rows.map((comment) => [comment.id, comment])), true);
};

const recheckGuard = (occurredAt: string) => {
  const start = Date.parse(occurredAt);
  // Twenty rewrites only the first column reference in a timestamp equality on update.
  return `status: { eq: RECHECK } and: [
    { occurredAt: { gte: "${new Date(start).toISOString()}" } }
    { occurredAt: { lt: "${new Date(start + 1).toISOString()}" } }
    { ${WITH_DELETED} }
  ]`;
};

const invalidateExistingPageComments = async (api: Api, comments: Map<string, Comment>, requireAll: boolean) => {
  const saved = await api.readWhereIn<Comment>('pageComments', 'id status postKey commentText authorName occurredAt', 'id', [...comments.keys()], WITH_DELETED);
  if (requireAll && saved.length !== comments.size) throw new Error('Missing Page comment');
  const updates = new Map<string, { id: string; value: Partial<Comment> }[]>();
  const expected = new Map<string, Comment>();
  for (const previous of saved) {
    const next = merge(previous, comments.get(previous.id)!);
    if (next.status === 'RECEIVED') {
      if (!previous.authorName && next.authorName) {
        const guard = 'status: { eq: RECEIVED } ' + textRevision('authorName', null);
        const changes = updates.get(guard) ?? [];
        changes.push({ id: previous.id, value: { authorName: next.authorName } });
        updates.set(guard, changes);
      }
      continue;
    }
    if (previous.status === 'REMOVED') continue;
    const fillPost = !previous.postKey && next.postKey;
    if (previous.status === next.status && !fillPost && next.occurredAt === previous.occurredAt) continue;
    const guard = next.status === 'REMOVED' ? `status: { in: [RECEIVED, RECHECK] } ${WITH_DELETED}`
      : previous.status === 'RECEIVED' ? `status: { eq: RECEIVED } ${WITH_DELETED}`
      : recheckGuard(previous.occurredAt);
    const changes = updates.get(guard) ?? [];
    changes.push({ id: previous.id, value: {
      status: next.status, commentText: null, authorName: null, occurredAt: next.occurredAt, ...(fillPost ? { postKey: fillPost } : {}),
    } });
    updates.set(guard, changes);
    expected.set(previous.id, next);
  }
  for (const [guard, changes] of updates) {
    await api.updateByValueIds('PageComment', 'PageComments', changes, (value) => value, guard);
  }
  if (!expected.size) return;
  const current = await api.readWhereIn<Comment>('pageComments', 'id status commentText postKey occurredAt', 'id', [...expected.keys()], WITH_DELETED);
  const confirmed = current.every((record) => {
    const next = expected.get(record.id)!;
    if (record.commentText) return false;
    if (record.status === 'REMOVED') return true;
    return record.status === next.status && (!next.postKey || record.postKey === next.postKey) &&
      Date.parse(record.occurredAt) >= Date.parse(next.occurredAt);
  });
  if (current.length !== expected.size || !confirmed) throw new Error('Page comment invalidation failed');
};
