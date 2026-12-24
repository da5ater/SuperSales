import { pageMapping } from 'src/connections/page-answer';
import { trialOrigin } from 'src/connections/trial';
import { type DecisionItem, type DecisionSpec } from 'src/command-center/contract';
import { isolate } from 'src/command-center/emit';
import { LISTING, PAGE_COMMENT, POST, uid } from 'src/ids';

type Question = {
  id: string;
  pageKey: string;
  postKey: string;
  commentKey: string;
  commentText: string | null;
  authorName: string | null;
  occurredAt: string;
  updatedAt: string;
  status: 'RECEIVED' | 'RECHECK' | 'REMOVED';
};
type Publication = {
  id: string;
  externalPostId: string;
  channel: string;
  status: string;
  updatedAt: string;
  listing: { id: string; name: string | null; updatedAt: string } | null;
};

const eventTime = new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'medium' });

export const pageQuestion: DecisionSpec = {
  label: 'تعليق فيسبوك',
  urgency: 3,
  access: { objects: [PAGE_COMMENT.object, POST.object, LISTING.object], fields: [], money: [] },
  approve: null,
  read: async (api) => {
    const page = process.env.FB_PAGE_ID?.trim();
    if (!page || !/^[1-9]\d{0,39}$/.test(page)) return [];
    const rows = await api.readAll<Question>(
      'pageComments', 'id pageKey postKey commentKey commentText authorName occurredAt updatedAt status',
      `{ pageKey: { eq: "${page}" }, status: { in: [RECEIVED, RECHECK] } }`,
    );
    const questions = rows.filter((q) =>
      q.pageKey === page && (q.status === 'RECEIVED' || q.status === 'RECHECK') && q.postKey?.startsWith(page + '_') &&
      /^[1-9]\d{0,39}$/.test(q.postKey.slice(page.length + 1)) && /^[1-9]\d{0,39}(_[1-9]\d{0,39})?$/.test(q.commentKey) &&
      q.id === uid(`pageComment.${page}.${q.commentKey}`) && Number.isFinite(Date.parse(q.occurredAt)),
    );
    const keys = [...new Set(questions.map((q) => q.postKey))];
    const trial = trialOrigin(process.env);
    const configured = !process.env.TEST_CONNECTION_ORIGIN && !!process.env.FB_COMMENTS_APP_ID;
    const posts = await api.readWhereIn<Publication>(
      'posts', trial || configured ? 'id externalPostId status channel updatedAt listing { id name updatedAt }' : 'id externalPostId status channel listing { id name }', 'externalPostId', keys, 'channel: { eq: FB_PAGE } status: { eq: PUBLISHED }',
    );
    const byKey = new Map<string, Publication[]>();
    for (const post of posts) {
      if (post.status !== 'PUBLISHED' || post.channel !== 'FB_PAGE') continue;
      const matches = byKey.get(post.externalPostId) ?? [];
      matches.push(post);
      byKey.set(post.externalPostId, matches);
    }
    return questions.map((q): DecisionItem => {
      const matches = byKey.get(q.postKey) ?? [];
      const post = matches.length === 1 ? matches[0] : null;
      const listing = post?.listing?.id ? post.listing : null;
      const source = matches.length > 1 ? 'أكتر من بوست بنفس الرقم، راجع الربط'
        : !post ? 'مفيش بوست مطابق. راجع الرابط وافتح العرض ← البوست ← البوستات. سجّل الرقم كامل في «رقم البوست على القناة» لبوست صفحة فيسبوك منشور'
        : !listing ? 'البوست مش مربوط بعرض، افتحه واختار العرض'
        : `العرض من بوست الصفحة · ${isolate(listing.name?.trim() || listing.id)}`;
      const postId = q.postKey.slice(page.length + 1);
      const commentId = q.commentKey.split('_').pop();
      return {
        recordId: q.id,
        version: uid(JSON.stringify([q.status, q.occurredAt, q.updatedAt, q.postKey, matches.length, post?.id, listing?.id, listing?.name])),
        line: q.status === 'RECEIVED' && q.commentText?.trim() ? isolate(q.commentText) : 'التعليق اتغيّر، راجع النص على فيسبوك',
        detail: [q.status === 'RECEIVED' && q.authorName ? isolate(q.authorName) : null, `بوست ${isolate(q.postKey)}`, eventTime.format(new Date(q.occurredAt)), source].filter(Boolean).join(' · '),
        ...(configured && q.status === 'RECEIVED' && q.commentText?.trim() && post && listing
          ? { pageReview: pageMapping(q, post, listing) } : {}),
        ...(trial ? {
          trialReply: uid(JSON.stringify([q.postKey, post?.id, listing?.id, listing?.name])),
          // Claiming and recording a reply change q.updatedAt, even when the
          // question, publication and listing terms are still identical.
          trialReviewKey: uid(JSON.stringify([q.id, q.status, q.commentText, q.occurredAt, q.postKey, matches.length,
            post?.id, post?.updatedAt, listing?.id, listing?.name, listing?.updatedAt])),
        } : {}),
        commentUrl: `https://www.facebook.com/${page}/posts/${postId}?comment_id=${commentId}`,
        money: { amount: null, currency: null },
        dueAt: null,
        open: post ? { subject: 'post', id: post.id } : { subject: 'pageComment', id: q.id },
      };
    });
  },
};
