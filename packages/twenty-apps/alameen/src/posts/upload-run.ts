import { createHash } from 'node:crypto';

import { type Api } from 'src/command-center/contract';
import { MEDIA, uid } from 'src/ids';
import { createOnce, WITH_DELETED } from 'src/jobs/api';
import { ctaLine, draftCaption } from 'src/posts/caption';
import { type NewMedia, type OpenDraft, planDrafts } from 'src/posts/draft';
import { fileType, mediaName, openFile, uploadStream } from 'src/posts/files';
import { createMp4Probe } from 'src/posts/mp4-probe';
import { photoIssues, videoIssues } from 'src/posts/specs';
import { NO_RUN, type Run } from 'src/running/track';
import { buildViviaContext, viviaInput, viviaQuery } from 'src/vivia/context';

// The brother's upload (#99): files dropped on a listing's ارفع ملفات البوست field become Media (edited,
// internal until Mohamed publishes), each checked against Facebook's specs as it streams, and the new ones are
// gathered into draft posts that land on اليوم. Idempotent: a rerun finds the media it made by their ids.

type StagedFile = { fileId: string; label: string; extension?: string | null; url?: string | null };

const MEDIA_FIELDS = 'id kind createdAt widthPx heightPx durationSeconds file { fileId }';

// A media made from one uploaded file is named by that file, so a rerun after a crash never makes it twice.
export const uploadedMediaId = (listingId: string, fileId: string) => uid(`media.upload.${listingId}.${fileId}`);
export const draftPostId = (firstMediaId: string) => uid(`post.draft.${firstMediaId}`);

// One pass over the file: its sha256, its size, and for a video what Facebook checks.
const inspect = async (stream: ReadableStream<Uint8Array>, isVideo: boolean) => {
  const hash = createHash('sha256');
  const probe = isVideo ? createMp4Probe() : null;
  let size = 0;
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    hash.update(chunk);
    probe?.push(chunk);
    size += chunk.length;
  }
  return { checksum: hash.digest('hex'), size, probe: probe?.result() ?? null };
};

export type FileOutcome =
  | { fileId: string; outcome: 'created' | 'existed' | 'duplicate'; mediaId: string }
  | { fileId: string; outcome: 'failed'; error: string };

const ingestFile = async (api: Api, listingId: string, file: StagedFile): Promise<FileOutcome> => {
  const mediaId = uploadedMediaId(listingId, file.fileId);
  if ((await api.readWhereIn<{ id: string }>('medias', 'id', 'id', [mediaId], WITH_DELETED)).length) return { fileId: file.fileId, outcome: 'existed', mediaId };
  if (!file.url) return { fileId: file.fileId, outcome: 'failed', error: 'no url' };

  const { kind, contentType } = fileType(file.label, file.extension);
  const { checksum, size, probe } = await inspect((await openFile(file.url)).stream, kind === 'VIDEO');
  // The same bytes already on file (B9's checksum): the copy is dropped, not made a second media.
  // The same rule as media-file (B9): bytes on file anywhere, trashed rows included, are not stored twice.
  // A second copy made here would be destroyed by media-file a moment later, out of the draft it went into.
  const twin = await api.readAll<{ id: string }>('medias', 'id', `{ checksum: { eq: ${JSON.stringify(checksum)} } ${WITH_DELETED} }`);
  if (twin.length) return { fileId: file.fileId, outcome: 'duplicate', mediaId: twin[0].id };

  const issues = kind === 'VIDEO' ? videoIssues(probe, size) : kind === 'PHOTO' ? photoIssues(contentType, size) : [];
  const storedId = await uploadStream((await openFile(file.url)).stream, file.label, contentType, MEDIA.field.file);
  const media: { id: string } & Record<string, unknown> = {
    id: mediaId,
    name: mediaName(file.label),
    kind,
    // A paper or any other file is kept on the listing, but only photos and videos are post material.
    stage: kind === 'DOCUMENT' ? 'RAW' : 'EDITED',
    visibility: 'INTERNAL',
    listingId,
    file: [{ fileId: storedId, label: file.label }],
    // Hashed here already, so media-file finds it unchanged and a second upload of these bytes is caught.
    checksum,
    specIssues: issues.length ? issues.join('\n') : null,
    ...(probe?.video
      ? { widthPx: probe.video.width, heightPx: probe.video.height, durationSeconds: probe.durationSeconds === null ? null : Math.round(probe.durationSeconds) }
      : {}),
  };
  await createOnce(api, 'Media', 'Medias', [media]);
  return { fileId: file.fileId, outcome: 'created', mediaId };
};

// The keyword a lead sends back: «عرض 1234», four digits from the post's id, the next free one when taken.
const keywordFor = async (api: Api, postId: string, taken: ReadonlySet<string>) => {
  let code = 1000 + (parseInt(postId.replace(/-/g, '').slice(0, 8), 16) % 9000);
  for (let attempt = 0; attempt < 20; attempt++, code = code === 9999 ? 1000 : code + 1) {
    const keyword = `عرض ${code}`;
    if (!taken.has(keyword) && !(await api.readAll<{ id: string }>('posts', 'id', `{ ctaKeyword: { eq: ${JSON.stringify(keyword)} } ${WITH_DELETED} }`)).length) return keyword;
  }
  return `عرض ${postId.slice(0, 8)}`;
};

const buildDrafts = async (api: Api, listingId: string, outcomes: readonly FileOutcome[]) => {
  const mediaIds = outcomes.flatMap((file) => file.outcome === 'created' || file.outcome === 'existed' ? [file.mediaId] : []);
  const listingFilter = `listingId: { eq: ${JSON.stringify(listingId)} }`;
  const eligible = `${listingFilter} postId: { is: NULL } stage: { eq: EDITED } visibility: { eq: INTERNAL } kind: { in: [PHOTO, VIDEO] } checksum: { is: NOT_NULL }`;
  const uploaded = await api.readWhereIn<NewMedia & { file: { fileId: string }[] | null }>('medias', MEDIA_FIELDS, 'id', mediaIds, eligible);
  const unassigned = uploaded.filter((media) => media.file?.[0]?.fileId);
  if (!unassigned.length) return { created: 0, extended: 0 };

  const pageDraft = `${listingFilter} status: { eq: DRAFT } channel: { eq: FB_PAGE }`;
  const drafts = await api.readAll<{ id: string; postType: string }>('posts', 'id postType', `{ ${pageDraft} }`);
  const inDrafts = await api.readWhereIn<{ id: string; postId: string }>('medias', 'id postId', 'postId', drafts.map((d) => d.id));
  const open: OpenDraft[] = drafts.map((d) => ({ ...d, mediaIds: inDrafts.filter((m) => m.postId === d.id).map((m) => m.id) }));
  const plan = planDrafts(unassigned, open);

  const { listing, ...rest } = await api.gql<Parameters<typeof viviaInput>[0]>(viviaQuery, { id: listingId });
  const context = listing ? buildViviaContext(viviaInput({ listing, ...rest }), new Date()) : null;

  const rows = [];
  const taken = new Set<string>();
  for (const draft of plan.create) {
    const postId = draftPostId(draft.firstMediaId);
    const keyword = await keywordFor(api, postId, taken);
    taken.add(keyword);
    rows.push({
      id: postId,
      name: `بوست ${keyword}`,
      listingId,
      channel: 'FB_PAGE',
      postType: draft.postType,
      status: 'DRAFT',
      caption: context ? draftCaption(context, keyword) : ctaLine(keyword),
      ctaKeyword: keyword,
    });
  }
  const created = await createOnce(api, 'Post', 'Posts', rows);
  const conflict = 'المسودة أو الملفات اتغيرت أثناء الرفع. جرّب تاني.';
  if (created !== rows.length) {
    const targets = await api.readWhereIn<{ id: string }>('posts', 'id', 'id', rows.map((row) => row.id), pageDraft);
    if (targets.length !== rows.length) throw new Error(conflict);
  }
  for (const draft of plan.extend) {
    const updated = await api.updateByValue('Post', 'Posts', [{ id: draft.postId, value: draft.postType }], (postType) => ({ postType }), pageDraft);
    if (updated !== 1) throw new Error(conflict);
  }
  const assignments = [
    ...plan.create.flatMap((draft) => draft.mediaIds.map((id) => ({ id, value: draftPostId(draft.firstMediaId) }))),
    ...plan.extend.flatMap((draft) => draft.mediaIds.map((id) => ({ id, value: draft.postId }))),
  ];
  const assigned = await api.updateByValue('Media', 'Medias', assignments, (postId) => ({ postId }), eligible);
  if (assigned !== assignments.length) throw new Error(conflict);
  return { created, extended: plan.extend.length };
};

// Stops between files once someone pressed أوقف, and then writes nothing more: rewriting the field would be a
// listing.updated on postUpload, which starts a new run that picks the rest up, undoing the stop. The whole field
// stays as it was; the next upload finds the media this run made by their ids (outcome existed) and takes them out.
// The media made before the stop are still drafted: buildDrafts writes only Media and Posts, so it starts no run.
export const handleUpload = async (api: Api, listingId: string, run: Run = NO_RUN) => {
  const started = Date.now();
  const read = async () =>
    (
      await api.readWhereIn<{ id: string; postUpload: StagedFile[] | null }>('listings', 'id postUpload { fileId label extension url }', 'id', [listingId])
    )[0] ?? null;
  const listing = await read();
  const staged = listing?.postUpload ?? [];

  const outcomes: FileOutcome[] = [];
  let stopped = false;
  for (const [index, file] of staged.entries()) {
    if (run.stopRequested) {
      stopped = true;
      break;
    }
    run.step(`بجهز ملف ${index + 1} من ${staged.length}`, (index / staged.length) * 100);
    try {
      outcomes.push(await ingestFile(api, listingId, file));
    } catch (error) {
      // Left in the field: the next upload there retries it, and the log line says why it failed.
      outcomes.push({ fileId: file.fileId, outcome: 'failed', error: String(error).slice(0, 200) });
    }
  }

  const drafts = await buildDrafts(api, listingId, outcomes);
  if (stopped) {
    const summary = { listingId, files: outcomes, drafts, stopped: true, ms: Date.now() - started };
    console.log(JSON.stringify(summary));
    return summary;
  }

  // Takes out only what this run handled, re-read just before, so a file the brother added meanwhile stays
  // (and its own update starts the next run). Removing a file from the field deletes the staged copy.
  const handled = new Set(outcomes.filter((o) => o.outcome !== 'failed').map((o) => o.fileId));
  if (handled.size) {
    const current = (await read())?.postUpload ?? [];
    const remaining = current.filter((file) => !handled.has(file.fileId)).map(({ fileId, label }) => ({ fileId, label }));
    await api.gql('mutation($id: UUID!, $data: ListingUpdateInput!) { updateListing(id: $id, data: $data) { id } }', {
      id: listingId,
      data: { postUpload: remaining },
    });
  }

  const summary = { listingId, files: outcomes, drafts, ms: Date.now() - started };
  console.log(JSON.stringify(summary));
  return summary;
};

