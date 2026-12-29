import { uid } from 'src/ids';
import { staleBefore } from 'src/jobs/freshness';
import { sameUpdate } from 'src/vivia/update-guards';
import { type Api } from 'src/command-center/contract';
import { createFacebook, facebookConfig, NOT_CONNECTED, type Published, type Upload } from 'src/posts/facebook';
import { fileType, openFile } from 'src/posts/files';

// Publishing one draft (#99). Mohamed's انشر على الصفحة on اليوم moves the post from DRAFT to PUBLISHING in one
// guarded write; that write starts this function, which sends the files to the Page and then records the
// post's link and flips its files to published (and public, so Vivia may send them). A failure puts the post
// back to DRAFT with the reason, and it returns to اليوم.

// The publish function's time limit. A post still PUBLISHING five minutes past it was left by a run that died,
// so no run can still be sending it: it shows on اليوم again, with a warning to check the Page first.
export const PUBLISH_TIMEOUT_SECONDS = 900;
export const STALE_PUBLISHING_MS = (PUBLISH_TIMEOUT_SECONDS + 5 * 60) * 1000;

export type PublishTarget = {
  postType: string;
  listingId: string | null;
  listing: { id: string; propertyId: string | null; status: string; deletedAt: string | null; updatedAt: string;
    lastConfirmedAt: string | null; property: { id: string; updatedAt: string; deletedAt: string | null } | null } | null;
};
export const OFFER_FIELDS = 'id propertyId status deletedAt updatedAt lastConfirmedAt property { id deletedAt updatedAt }';
const TARGET_FIELDS = `postType listingId listing { ${OFFER_FIELDS} }`;
export const CHECK_OFFER = 'راجع ربط العقار وحالة العرض المتاح';

// Standalone market notes are text only. A missing or hidden relation on an offer is never a market note.
export const publishable = ({ postType, listingId, listing }: PublishTarget, now: Date) => {
  if (listingId === null) return listing === null && postType === 'TEXT';
  const confirmed = Date.parse(listing?.lastConfirmedAt ?? '');
  return !!listingId && listing?.id === listingId && !!listing.propertyId && listing.deletedAt === null &&
    listing.property?.id === listing.propertyId && listing.property.deletedAt === null &&
    Number.isFinite(Date.parse(listing.updatedAt)) && Number.isFinite(Date.parse(listing.property.updatedAt)) &&
    listing.status === 'AVAILABLE' && confirmed > +staleBefore(now) && confirmed <= +now;
};

type PostRow = PublishTarget & { id: string; updatedAt: string; status: string; caption: string | null; publishError: string | null };
export type ReviewedMedia = {
  id: string; listingId: string | null; kind: string; updatedAt: string;
  shot: string | null; deletedAt: string | null; stage: string; visibility: string; checksum: string | null;
  file: { fileId: string; label: string; extension?: string | null; url?: string | null }[] | null;
};
type MediaRow = ReviewedMedia & { createdAt: string };
export const MEDIA_FIELDS = 'id listingId kind updatedAt deletedAt shot stage visibility checksum';

// Stable across signing a fresh file URL, claiming the job, and clearing a prior error.
export const publishRevision = (post: PublishTarget & { id: string; caption: string | null }, media: readonly ReviewedMedia[]) =>
  uid(JSON.stringify([
    post.id, post.postType, post.caption, post.listingId, post.listing?.propertyId, post.listing?.lastConfirmedAt,
    post.listing?.updatedAt, post.listing?.property?.updatedAt,
    [...media].sort((a, b) => a.id.localeCompare(b.id)).map(m => [
      m.id, m.listingId, m.updatedAt, m.kind, m.stage, m.visibility, m.shot, m.deletedAt, m.checksum,
      m.file?.map(f => [f.fileId, f.label, f.extension]),
    ]),
  ]));

export const isPublishStart = (before: string | undefined, after: string | undefined) => before === 'DRAFT' && after === 'PUBLISHING';

const POST_GUARD = (id: string, status: string) => `{ id: { eq: ${JSON.stringify(id)} }, status: { eq: ${status} } }`;

// Writes `data` only while the post is still PUBLISHING: two runs on one post never both record it.
const settle = async (api: Api, id: string, data: Record<string, unknown>) =>
  (
    await api.gql<{ updatePosts: { id: string }[] }>(`mutation($data: PostUpdateInput!) { updatePosts(filter: ${POST_GUARD(id, 'PUBLISHING')}, data: $data) { id } }`, {
      data,
    })
  ).updatePosts.length > 0;

// A publish that did not happen: the post goes back to a draft with the reason and returns to اليوم, where a
// person can publish it again. Only while it is still PUBLISHING.
export const backToDraft = (api: Api, id: string, reason: string) =>
  settle(api, id, { status: 'DRAFT', publishError: reason.slice(0, 500), publishStartedAt: null });

// Twenty serves stored files without a length, and the reel upload host and a Content-Length need one: such a
// file is read through once to count its bytes, then opened again to send.
export const openSized = async (url: string) => {
  const first = await openFile(url);
  if (first.size) return first;
  let size = 0;
  for await (const chunk of first.stream as unknown as AsyncIterable<Uint8Array>) size += chunk.length;
  return { stream: (await openFile(url)).stream, size };
};

const asUpload = (media: MediaRow): Upload => {
  const file = media.file![0];
  return {
    filename: file.label,
    contentType: fileType(file.label, file.extension).contentType,
    open: () => openSized(file.url!),
  };
};

export const handlePublish = async (
  api: Api, postId: string, env: Readonly<Record<string, string | undefined>>, fetchImpl: typeof fetch = fetch,
  queued?: { listingId?: string | null; updatedAt?: string },
) => {
  const started = Date.now();
  const log = (outcome: string, extra: object = {}) => {
    const summary = { postId, outcome, ...extra, ms: Date.now() - started };
    console.log(JSON.stringify(summary));
    return summary;
  };

  const read = async () => (await api.readWhereIn<PostRow>('posts', 'id status updatedAt caption publishError ' + TARGET_FIELDS, 'id', [postId]))[0];
  const post = await read();
  if (!post || post.status !== 'PUBLISHING') return log('skip');
  const approvedAt = Date.parse(queued ? queued.updatedAt ?? '' : post.updatedAt);
  if (!Number.isFinite(approvedAt) || Date.parse(post.updatedAt) !== approvedAt) return log('skip', { reason: 'superseded' });
  // A media read may time out. Leave the approved revision untouched so its event can retry.
  const readMedia = async () => (await api.readAll<MediaRow>('medias',
    `${MEDIA_FIELDS} createdAt file { fileId label extension url }`,
    `{ postId: { eq: ${JSON.stringify(postId)} } }`))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  // Use the trigger timestamp, never the later claim stamp. An edit in the same millisecond is ambiguous.
  const eligible = (row: PostRow) => publishable(row, new Date()) && (!row.listing || Date.parse(row.listing.updatedAt) < approvedAt);
  const validTarget = eligible(post) && (!queued || queued.listingId === post.listingId);
  const media = validTarget ? await readMedia() : [];

  // One run per publish: the first to stamp the post sends it. A replayed trigger or a second run finds the
  // stamp and sends nothing; the stamp goes when the post is a draft again.
  const claimed = await api.gql<{ updatePosts: { id: string }[] }>(
    `mutation($data: PostUpdateInput!) { updatePosts(filter: { id: { eq: ${JSON.stringify(postId)} }, status: { eq: PUBLISHING }, publishStartedAt: { is: NULL } ${sameUpdate(post.updatedAt)} }, data: $data) { id } }`,
    { data: { publishStartedAt: new Date().toISOString() } },
  );
  if (!claimed.updatePosts.length) return log('skip', { reason: 'claimed by another run' });

  const fail = async (reason: string) => {
    await backToDraft(api, postId, reason);
    return log('failed', { reason });
  };

  // The queued approval binds the exact post, linked property and files the operator saw.
  const reviewed = (row: PostRow, files: MediaRow[]) => row.publishError === post.publishError &&
    row.publishError?.startsWith(`review:${publishRevision(row, files)}:`);
  if (!validTarget || !reviewed(post, media)) {
    return fail(CHECK_OFFER);
  }
  const config = facebookConfig(env);
  if (!config) return fail(NOT_CONNECTED);

  // Approval covers the selected edited uploads, including the office's as-yet internal files.
  // Never include documents, paper scans, raw footage or an attachment edited after that decision.
  const approved = (item: MediaRow) => item.listingId === post.listingId && item.deletedAt === null &&
    Date.parse(item.updatedAt) < approvedAt && item.stage === 'EDITED' && item.shot !== undefined && item.shot !== 'PAPERS' &&
    (item.visibility === 'INTERNAL' || item.visibility === 'PUBLIC') && !!item.checksum?.trim() &&
    (item.kind === 'PHOTO' || item.kind === 'VIDEO') && item.file?.length === 1 && !!item.file[0].fileId &&
    !!item.file[0].url && fileType(item.file[0].label, item.file[0].extension).kind === item.kind;
  if (!media.every(approved)) return fail(CHECK_OFFER);
  const videos = media.filter((m) => m.kind === 'VIDEO');
  const photos = media.filter((m) => m.kind === 'PHOTO');
  const message = post.caption ?? '';
  const recheck = async () => {
    const [live, files] = await Promise.all([read(), readMedia()]);
    if (!live || live.id !== postId || live.status !== 'PUBLISHING' || !eligible(live) ||
        !reviewed(live, files) || !files.every(approved)) throw new Error(CHECK_OFFER);
  };
  // File transfers may take minutes. Recheck even between an unpublished upload and its final feed post.
  const facebook = createFacebook(config, async (url, init) => {
    if (init?.method === 'POST') {
      try {
        await recheck();
      } catch (error) {
        if (init.body instanceof ReadableStream) await init.body.cancel();
        throw error;
      }
    }
    return fetchImpl(url, init);
  });

  let published: Published;
  try {
    if (post.postType === 'TEXT') {
      if (!message.trim()) return fail('البوست ده مفيهوش كلام');
      // Files on a text post would be dropped without a word: it goes back with the reason instead.
      if (media.length) return fail('بوست الكلام ده عليه ملفات: شيلها أو غيّر شكل البوست');
      published = await facebook.publishText(message);
    } else if (post.postType === 'REEL' || post.postType === 'VIDEO') {
      if (!videos.length) return fail('البوست ده مفيهوش فيديو');
      const video = asUpload(videos[0]);
      published = post.postType === 'REEL' ? await facebook.publishReel(video, message) : await facebook.publishVideo(video, message);
    } else {
      if (!photos.length) return fail('البوست ده مفيهوش صور');
      published = await facebook.publishPhotos(photos.map(asUpload), message);
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }

  // The files first: a run that dies before recording the post leaves it PUBLISHING, which returns to اليوم
  // with a warning to check the Page; one that died after recording it would leave its files unpublished.
  const sent = (post.postType === 'TEXT' ? [] : post.postType === 'REEL' || post.postType === 'VIDEO' ? videos.slice(0, 1) : photos).map((m) => m.id);
  // The post is live on the Page now: a failed flip is logged and never keeps it from being recorded.
  const flipError = await recheck()
    .then(() => api.updateByValue('Media', 'Medias', sent.map((id) => ({ id, value: true })),
      () => ({ stage: 'PUBLISHED', visibility: 'PUBLIC' }),
      `postId: { eq: "${postId}" } listingId: { eq: "${post.listingId}" } updatedAt: { lt: "${new Date(approvedAt).toISOString()}" }`))
    .then((count) => count === sent.length ? null : CHECK_OFFER)
    .catch((error: unknown) => String(error).slice(0, 200));
  const recorded = await settle(api, postId, {
    status: 'PUBLISHED',
    publishError: null,
    publishStartedAt: null,
    url: { primaryLinkUrl: published.url, primaryLinkLabel: '', secondaryLinks: [] },
    externalPostId: published.externalPostId,
    postedAt: new Date().toISOString(),
  });
  return log('published', { recorded, url: published.url, media: sent.length, ...(flipError ? { flipError } : {}) });
};
