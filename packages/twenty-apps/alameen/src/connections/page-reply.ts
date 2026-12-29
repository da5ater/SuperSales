import { randomUUID } from 'node:crypto';

import { switchesCovering } from 'src/command-center/jobs';
import { vivia } from 'src/command-center/modules/vivia.module';
import { type Evidence, type Listing, pageAnswer, pageMapping, type Review } from 'src/connections/page-answer';
import { pageFeed } from 'src/connections/page-feed';
import { accountStatus, trialOrigin } from 'src/connections/trial';
import { uid } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { GRAPH_VERSION } from 'src/posts/facebook';
import { offSwitch } from 'src/running/track';
import { sameUpdate, textRevision } from 'src/vivia/update-guards';

type Api = Pick<ReturnType<typeof createApi>, 'readWhereIn' | 'readAll' | 'updateByValue'>;
type Comment = { id: string; updatedAt: string; pageKey: string; postKey: string; commentKey: string; commentText: string; status: string; replyState: string | null };
type Post = { id: string; updatedAt: string; caption: string | null; listing: (Listing & { name?: string | null; deletedAt: string | null }) | null; externalPostId: string; channel: string; status: string };
type Env = Readonly<Record<string, string | undefined>>;
const changed = { message: 'البيانات اتغيّرت، راجع المعاينة من جديد' };
const unknown = { message: 'النتيجة مش مؤكدة، راجع الردود قبل أي محاولة تانية' };
const reconnect = { message: 'راجع صلاحية الرد وجدّد الاتصال بالصفحة من الاتصالات' };

const destination = async (env: Env, comment: Comment) => {
  const origin = trialOrigin(env);
  if (!origin) return null;
  const health = await accountStatus(env, 'page');
  if (health?.active !== true || health.appFeed !== true || typeof health.expires !== 'number' || health.expires <= Date.now()) return null;
  let readToken = '';
  let replyToken = '';
  await pageFeed(env, undefined, fetch, (value) => { replyToken = value; }, (value) => { readToken = value; });
  if (!readToken) return null;
  const url = origin + '/' + GRAPH_VERSION + '/' + comment.commentKey;
  const request = async (path: string, body?: URLSearchParams) => {
    const response = await fetch(url + path, { method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(4000),
      headers: { Authorization: 'Bearer ' + (body ? replyToken : readToken) }, body });
    if (!response.ok) throw new Error('Trial unavailable');
    return await response.json();
  };
  const parent = await request('?fields=id,message,post,can_comment');
  if (!parent || parent.error || typeof parent.id !== 'string' || typeof parent.post?.id !== 'string' ||
      typeof parent.message !== 'string' || [parent.can_comment, parent.takeover, parent.paused, parent.optedOut].some((flag) => typeof flag !== 'boolean')) {
    return 'تعذّر التأكد من حالة التعليق، راجعه قبل أي محاولة تانية';
  }
  if (parent.id !== comment.commentKey || parent.post.id !== comment.postKey || parent.message !== comment.commentText) {
    return 'التعليق اتغيّر، راجع النص والبوست الأصلي';
  }
  if (parent.optedOut) return 'صاحب التعليق طلب عدم الرد، سيب التعليق من غير رد';
  if (parent.takeover) return 'زميل استلم التعليق يدويًا، راجع معاه قبل ما ترد';
  if (parent.paused) return 'الرد متوقف مؤقتًا، راجع سبب الإيقاف قبل ما تكمّل';
  if (!parent.can_comment) return 'الردود مقفولة، راجع إعدادات التعليقات على البوست';
  const replies = await request('/comments?fields=id,from,parent,message');
  if (!Array.isArray(replies.data) || replies.paging || replies.error || replies.complete !== true) throw new Error('Incomplete reply history');
  return { replies: replies.data as { id: string; parent: { id: string }; from: { id: string }; message: string; requestId?: string }[],
    send: replyToken ? (message: string) => request('/comments', new URLSearchParams({ message, requestId: comment.id })) : null };
};

export const reviewReply = async (api: Api, env: Env, body: Record<string, unknown>): Promise<Review> => {
  const page = env.FB_PAGE_ID;
  const configured = body.action === 'page-preview' || body.action === 'page-takeover';
  if (configured ? env.TEST_CONNECTION_ORIGIN : !trialOrigin(env)) return reconnect;
  if (!page || !/^[1-9]\d{0,39}$/.test(page) || typeof body.id !== 'string') return reconnect;
  if (configured) {
    const feed = await pageFeed(env);
    if (feed.state !== 'subscribed' || feed.pageId !== page) return { message: 'جدّد توصيل الصفحة وراجع اشتراك التعليقات من الاتصالات' };
  }
  const read = async () => {
    const [row] = await api.readWhereIn<Comment>('pageComments', 'id pageKey postKey commentKey commentText status replyState updatedAt', 'id', [String(body.id)]);
    if (!row || row.id !== body.id || row.pageKey !== page || row.id !== uid('pageComment.' + page + '.' + row.commentKey) ||
        !/^[1-9]\d{0,39}(_[1-9]\d{0,39})?$/.test(row.commentKey) || !row.postKey?.startsWith(page + '_') ||
        !/^[1-9]\d{0,39}$/.test(row.postKey.slice(page.length + 1)) || row.status !== 'RECEIVED' || !row.commentText) return null;
    return row;
  };
  const q = await read();
  if (!q) return { message: 'راجع التعليق الأصلي، اتعدّل أو اتحذف' };
  const save = (prior: string | null, value: string) => api.updateByValue('PageComment', 'PageComments', [{ id: q.id, value }],
    (replyState) => ({ replyState }), 'status: { eq: RECEIVED } ' + textRevision('replyState', prior) +
      (configured ? ' ' + sameUpdate(q.updatedAt) : ''));
  if (q.replyState === 'manual') return { message: 'استلمت التعليق يدويًا، الرد متوقف' };
  if (configured && q.replyState) return { message: 'راجع حالة الرد مع الفريق قبل استلام التعليق' };
  if (q.replyState?.startsWith('sent:')) return { message: 'تم الرد مرة واحدة في التجربة', receipt: q.replyState.slice(5), parent: q.commentKey };
  if (body.action === 'takeover') {
    if (q.replyState) return unknown;
    return await save(null, 'manual') ? { message: 'استلمت التعليق يدويًا، الرد متوقف' } : changed;
  }
  const draft = async (): Promise<Review> => {
    if (await offSwitch(api, switchesCovering(vivia, 'listingReadiness'))) return { message: 'فيفيا متوقفة، راجع مفتاح التشغيل' };
    // Twenty omits the nested property unless the parent listing selects deletedAt.
    const posts = await api.readWhereIn<Post>('posts', 'id externalPostId channel status updatedAt caption listing { id deletedAt name propertyId status updatedAt property { id deletedAt } limitedReplies lastConfirmedAt installmentYears askingPrice { amountMicros currencyCode } }',
      'externalPostId', [q.postKey], 'channel: { eq: FB_PAGE } status: { eq: PUBLISHED }');
    const post = posts[0];
    if (posts.length !== 1 || post.externalPostId !== q.postKey || post.status !== 'PUBLISHED' || post.channel !== 'FB_PAGE' || post.listing?.deletedAt !== null) return { message: 'راجع ربط البوست المنشور بعرض واحد' };
    const mapping = configured ? pageMapping(q, post, post.listing) : uid(JSON.stringify([q.postKey, post.id, post.listing.id, post.listing.name]));
    if (body.mapping !== mapping) return { message: 'ربط البوست اتغيّر، حدّث اليوم وراجع العرض' };
    const evidence = await api.readWhereIn<Evidence>('listingQuestions', 'id listingId question answer answerApproval', 'listingId', [post.listing.id], 'answerApproval: { is: NOT_NULL }');
    const answer = pageAnswer(q.commentText, post.listing, post.caption, evidence, new Date(), [page, q.postKey, q.commentKey, post.id]);
    if (!configured) return answer;
    return {
      text: answer.text, source: answer.source, parent: q.commentKey, canTakeOver: true,
      message: answer.text ? 'مسودة للمراجعة فقط، مفيش إرسال لفيسبوك' : answer.message,
      reviewKey: uid(JSON.stringify([env.APPLICATION_ID, env.FB_COMMENTS_APP_ID, mapping, answer, post.caption, post.listing, evidence])),
    };
  };
  if (configured) {
    const review = await draft();
    if (body.action === 'page-preview' || !review.reviewKey) return review;
    if (body.reviewKey !== review.reviewKey) return changed;
    return await save(null, 'manual') ? { message: 'استلمت التعليق يدويًا، الرد متوقف' } : changed;
  }
  const fingerprint = (message: string) => uid(JSON.stringify([env.APPLICATION_ID, env.FB_COMMENTS_APP_ID, trialOrigin(env), page, q.postKey, q.commentKey, message]));
  const matches = (r: { id: string; from?: { id: string }; parent?: { id: string }; requestId?: string; message: string }, expected?: string) =>
    typeof r.id === 'string' && /^[1-9]\d{0,39}(_[1-9]\d{0,39})?$/.test(r.id) && r.id !== q.commentKey &&
    r.parent?.id === q.commentKey && r.from?.id === page && r.requestId === q.id && typeof r.message === 'string' && fingerprint(r.message) === expected;
  const target = await destination(env, q);
  if (!target) return reconnect;
  if (typeof target === 'string') return { message: target };
  if (target.replies.length) {
    const receipt = target.replies.find((r) => matches(r, q.replyState?.split(':').pop()));
    if (!receipt) return { message: 'فيه رد بالفعل، راجع التعليق بنفسك' };
    await save(q.replyState, 'sent:' + receipt.id);
    return { message: 'اتأكدنا من الرد في التجربة', receipt: receipt.id, parent: q.commentKey };
  }
  // An empty read may lag a committed reply. Neither an expired claim nor a
  // timeout proves absence. Only a matching receipt can settle that attempt.
  if (q.replyState) return unknown;
  if (!target.send && body.action === 'deliver') return reconnect;
  const review = await draft();
  if (body.action !== 'deliver') {
    const preview = { ...review, parent: q.commentKey, canTakeOver: true };
    if (!target.send && review.text) return { ...preview, revision: undefined,
      message: 'مسودة بس، مفيش إرسال. فعّل الرد المحلي من توصيل الصفحة في الاتصالات.' };
    return preview;
  }
  if (!review.text || !review.revision || review.revision !== body.revision) return changed;
  const claim = 'pending:' + randomUUID() + ':' + fingerprint(review.text);
  if (!await save(q.replyState, claim)) return unknown;
  try {
    const latest = await read();
    const live = latest && latest.replyState === claim && latest.commentText === q.commentText && latest.postKey === q.postKey ? await destination(env, latest) : null;
    if (typeof live === 'string' || !live?.send || live.replies.length || (await draft()).revision !== review.revision) {
      await save(claim, '');
      return typeof live === 'string' ? { message: live } : changed;
    }
    const result = await live.send(review.text);
    if (!matches(result, fingerprint(review.text))) throw new Error('Unconfirmed');
    await save(claim, 'sent:' + result.id);
    return { message: 'تم الرد مرة واحدة في التجربة', receipt: result.id, parent: q.commentKey };
  } catch {
    await save(claim, 'unknown:' + claim);
    return unknown;
  }
};
