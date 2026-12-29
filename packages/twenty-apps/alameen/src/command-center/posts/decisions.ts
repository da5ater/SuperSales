// The post helper's decision (#99): a draft post ready for the Page. The row shows the files and their Facebook
// problems, offers the caption to copy for the groups, and its approve publishes (moves the post to PUBLISHING;
// the post-publish function does the rest). Edit opens the post, where Mohamed changes the caption. A text post
// (the monthly market note, #111) has no files and is named by its own name, as it is about no listing.
import { randomUUID } from 'node:crypto';

import { type DecisionItem, type DecisionSpec } from 'src/command-center/contract';
import { pageQuestion } from 'src/command-center/posts/page-question';
import { about, toPrice } from 'src/command-center/crm/labels';
import { LISTING, MEDIA, POST, uid } from 'src/ids';
import { type Money } from 'src/jobs/api';
import { sameUpdate } from 'src/vivia/update-guards';
import { facebookConfig, NOT_CONNECTED } from 'src/posts/facebook';
import { CHECK_OFFER, MEDIA_FIELDS, OFFER_FIELDS, publishable, publishRevision, type PublishTarget, type ReviewedMedia, STALE_PUBLISHING_MS } from 'src/posts/publish-run';

type DraftRow = PublishTarget & {
  id: string;
  name: string | null;
  status: string;
  caption: string | null;
  publishError: string | null;
  createdAt: string;
  updatedAt: string;
  listing: { name: string | null; askingPrice: Money } | null;
};
type DraftMediaRow = { id: string; postId: string; updatedAt: string; kind: string; durationSeconds: number | null; specIssues: string | null };

const SHAPE: Record<string, string> = { REEL: 'ريل', VIDEO: 'فيديو', PHOTO: 'صورة', CAROUSEL: 'صور' };

const POST_FIELDS = `id name status postType caption publishError createdAt updatedAt listingId listing { ${OFFER_FIELDS} name askingPrice { amountMicros currencyCode } }`;
const REVIEW_FIELDS = `${MEDIA_FIELDS} postId durationSeconds specIssues file { fileId label extension }`;
const version = (post: DraftRow, media: ReviewedMedia[]) =>
  uid(JSON.stringify([post.status, post.updatedAt, post.publishError, publishRevision(post, media)]));

// A draft, or a publish that has been running long enough to have died.
const staleFilter = (now: Date) =>
  `{ and: [{ status: { eq: PUBLISHING } }, { updatedAt: { lt: ${JSON.stringify(new Date(now.getTime() - STALE_PUBLISHING_MS).toISOString())} } }] }`;
const openFilter = (now: Date) => `{ or: [{ status: { eq: DRAFT } }, ${staleFilter(now)}] }`;

// What the row says about the files: their shape and count, the video's length, then every Facebook problem.
export const draftDetail = (post: Pick<DraftRow, 'postType' | 'status' | 'publishError'>, media: readonly DraftMediaRow[]) => {
  const videos = media.filter((m) => m.kind === 'VIDEO');
  const photos = media.filter((m) => m.kind === 'PHOTO');
  const shape =
    post.postType === 'TEXT'
      ? 'كلام بس'
      : post.postType === 'REEL' || post.postType === 'VIDEO'
      ? `${SHAPE[post.postType]}${videos[0]?.durationSeconds ? ` ${videos[0].durationSeconds} ثانية` : ''}`
      : `${photos.length} ${photos.length === 1 ? 'صورة' : 'صور'}`;
  const issues = media.flatMap((m) => (m.specIssues ?? '').split('\n').filter((line) => line.trim() !== ''));
  return [
    shape,
    ...(media.length === 0 && post.postType !== 'TEXT' ? ['مفيش ملفات'] : []),
    ...issues.map((issue) => `⚠️ ${issue}`),
    ...(post.status === 'PUBLISHING' ? ['⚠️ النشر وقف في النص: بص على الصفحة قبل ما تنشر تاني'] : []),
    ...(post.publishError && !post.publishError.startsWith('review:') ? [`❌ ${post.publishError}`] : []),
  ].join(' · ');
};

export const POSTS_DECISIONS: Record<'post.ready' | 'page.question', DecisionSpec> = {
  'page.question': pageQuestion,
  'post.ready': {
    label: 'بوست جاهز',
    urgency: 2,
    access: { objects: [POST.object, MEDIA.object, LISTING.object], fields: [], money: [{ object: LISTING.object, field: LISTING.field.askingPrice }] },
    approve: {
      label: 'انشر على الصفحة',
      // Checked here too, so a page that is not connected answers at the click and the post stays a draft.
      run: async (api, recordId, now, seen) => {
        if (!facebookConfig(process.env)) return NOT_CONNECTED;
        const id = `{ id: { eq: ${JSON.stringify(recordId)} } }`;
        const [media, [post]] = await Promise.all([
          api.readAll<ReviewedMedia>('medias', REVIEW_FIELDS, `{ postId: { eq: ${JSON.stringify(recordId)} } }`),
          api.readAll<DraftRow>('posts', POST_FIELDS, `{ and: [${id}, ${openFilter(now)}] }`),
        ]);
        if (!post) return false;
        if (!publishable(post, now) || (seen && seen.version !== version(post, media))) return CHECK_OFFER;
        if (!media.length && post.postType !== 'TEXT') return 'البوست ده مفيهوش ملفات';

        // Twenty re-reads through the same filter to emit the event. Match our unique result
        // as well as the reviewed revision. The worker clears this marker when it settles.
        const move = async (from: string, revision: string, status: string) => {
          const marker = `review:${publishRevision(post, media)}:${randomUUID()}`;
          const filter = `{ id: { eq: ${JSON.stringify(recordId)} }, or: [
            { status: { eq: ${from} }, ${sameUpdate(revision)} },
            { status: { eq: ${status} }, publishError: { in: ["${marker}"] } }
          ] }`;
          const { updatePosts } = await api.gql<{ updatePosts: { id: string; updatedAt: string }[] }>(
            `mutation($data: PostUpdateInput!) { updatePosts(filter: ${filter}, data: $data) { id updatedAt } }`,
            { data: { status, publishError: marker, ...(status === 'DRAFT' && { publishStartedAt: null }) } },
          );
          return updatePosts[0];
        };
        const draft = post.status === 'PUBLISHING' ? await move('PUBLISHING', post.updatedAt, 'DRAFT') : post;
        return !!draft && !!await move('DRAFT', draft.updatedAt, 'PUBLISHING');
      },
    },
    read: async (api, now) => {
      const posts = await api.readAll<DraftRow>('posts', POST_FIELDS, openFilter(now));
      const media = await api.readWhereIn<DraftMediaRow & ReviewedMedia>('medias', REVIEW_FIELDS, 'postId', posts.map((p) => p.id));
      return posts.filter(post => publishable(post, now)).map((post): DecisionItem => {
        const own = media.filter((m) => m.postId === post.id);
        return {
          recordId: post.id,
          // What he saw: the caption, the files and the last error; a stale publish is another version.
          version: version(post, own),
          line: about('بوست جاهز للصفحة', post.listing?.name ?? post.name ?? ''),
          detail: draftDetail(post, own),
          money: toPrice(post.listing?.askingPrice ?? null),
          // Waiting starts when the draft is made: a post left a day grows more urgent.
          dueAt: new Date(new Date(post.createdAt).getTime() + 24 * 60 * 60 * 1000).toISOString(),
          open: { subject: 'post', id: post.id },
          copy: post.caption,
        };
      });
    },
  },
};
