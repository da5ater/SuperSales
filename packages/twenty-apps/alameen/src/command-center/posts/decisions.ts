// The post helper's decision (#99): a draft post ready for the Page. The row shows the files and their Facebook
// problems, offers the caption to copy for the groups, and its approve publishes (moves the post to PUBLISHING;
// the post-publish function does the rest). Edit opens the post, where Mohamed changes the caption. A text post
// (the monthly market note, #111) has no files and is named by its own name, as it is about no listing.
import { type DecisionItem, type DecisionSpec } from 'src/command-center/contract';
import { pageQuestion } from 'src/command-center/posts/page-question';
import { about, toPrice } from 'src/command-center/crm/labels';
import { LISTING, MEDIA, POST } from 'src/ids';
import { type Money } from 'src/jobs/api';
import { draftVersion } from 'src/posts/draft';
import { facebookConfig, NOT_CONNECTED } from 'src/posts/facebook';
import { CHECK_OFFER, publishable, type PublishTarget, STALE_PUBLISHING_MS, TARGET_FIELDS } from 'src/posts/publish-run';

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

const POST_FIELDS = 'id name status postType caption publishError createdAt updatedAt listingId listing { id propertyId status deletedAt updatedAt name askingPrice { amountMicros currencyCode } }';
const targetVersion = (post: PublishTarget) => `${post.listingId ?? ''}:${post.listing?.propertyId ?? ''}:`;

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
    ...(post.publishError ? [`❌ ${post.publishError}`] : []),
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
        const [media, [post]] = await Promise.all([
          api.readAll<{ id: string }>('medias', 'id', `{ postId: { eq: ${JSON.stringify(recordId)} } }`),
          api.readWhereIn<PublishTarget>('posts', TARGET_FIELDS, 'id', [recordId]),
        ]);
        if (!post || !publishable(post) || (seen && !seen.version.startsWith(targetVersion(post)))) return CHECK_OFFER;
        if (!media.length && post.postType !== 'TEXT') return 'البوست ده مفيهوش ملفات';
        // Only the status and the last error: a claim stamp is cleared where a post goes back to DRAFT, never here,
        // where a second click could wipe the stamp of a run already sending.
        const move = (status: string) =>
          api.gql('mutation($id: UUID!, $data: PostUpdateInput!) { updatePost(id: $id, data: $data) { id } }', {
            id: recordId,
            data: { status, publishError: null },
          });
        const id = `{ id: { eq: ${JSON.stringify(recordId)} } }`;
        const open = await api.readAll<{ id: string; status: string; updatedAt: string }>('posts', 'id status updatedAt', `{ and: [${id}, ${openFilter(now)}] }`);
        if (!open.length) return false;
        if (open[0].status === 'PUBLISHING') {
          // A dead run's post goes back to DRAFT first: only a move from DRAFT starts the publish function. The
          // move is guarded on the time it was read, so of two clicks on one stale row only one goes on. Postgres
          // keeps microseconds and the read gives milliseconds, so the guard is that millisecond, not an equality.
          const read = Date.parse(open[0].updatedAt);
          const within = `{ updatedAt: { gte: ${JSON.stringify(new Date(read).toISOString())} } }, { updatedAt: { lt: ${JSON.stringify(new Date(read + 1).toISOString())} } }`;
          const { updatePosts } = await api.gql<{ updatePosts: { id: string }[] }>(
            `mutation($data: PostUpdateInput!) { updatePosts(filter: { and: [${id}, { status: { eq: PUBLISHING } }, ${within}] }, data: $data) { id } }`,
            { data: { status: 'DRAFT', publishStartedAt: null } },
          );
          if (!updatePosts.length) return false;
        }
        // Written by id, not through a filter on status: Twenty re-reads a filtered update's rows with the same
        // filter, finds none once status changed, and sends no event, so the publish would never start. Two
        // clicks at once both write PUBLISHING; the second changes nothing, and only a change starts a run.
        await move('PUBLISHING');
        return true;
      },
    },
    read: async (api, now) => {
      const posts = await api.readAll<DraftRow>('posts', POST_FIELDS, openFilter(now));
      const media = await api.readWhereIn<DraftMediaRow>('medias', 'id postId updatedAt kind durationSeconds specIssues', 'postId', posts.map((p) => p.id));
      return posts.filter(publishable).map((post): DecisionItem => {
        const own = media.filter((m) => m.postId === post.id);
        return {
          recordId: post.id,
          // What he saw: the caption, the files and the last error; a stale publish is another version.
          version: `${targetVersion(post)}${post.status === 'PUBLISHING' ? 'stale-' : ''}${draftVersion(post.caption, own.map((m) => m.id + ':' + m.updatedAt), post.publishError)}`,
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
