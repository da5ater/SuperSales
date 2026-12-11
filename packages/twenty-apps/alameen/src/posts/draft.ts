import { videoFit } from 'src/posts/specs';

// Which of a listing's new edited files go into which draft post, pure. Facebook takes one video per post, or
// up to ten photos, never the two mixed: so every video is a draft of its own (a reel when it is vertical 9:16
// and short enough), and photos share one open photo draft, filled to ten before a second one starts.

export const MAX_PHOTOS_PER_POST = 10;

export type PostShape = 'REEL' | 'VIDEO' | 'PHOTO' | 'CAROUSEL';

export type NewMedia = {
  id: string;
  kind: string;
  createdAt: string;
  widthPx: number | null;
  heightPx: number | null;
  durationSeconds: number | null;
};

// A draft still waiting for Mohamed, with the media already in it.
export type OpenDraft = { id: string; postType: string; mediaIds: readonly string[] };

export type DraftPlan = {
  // Each new draft is named by its first media, so a rerun over the same files makes the same post.
  create: { firstMediaId: string; postType: PostShape; mediaIds: string[] }[];
  extend: { postId: string; postType: PostShape; mediaIds: string[] }[];
};

const byAge = (a: NewMedia, b: NewMedia) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
const photoShape = (count: number): PostShape => (count > 1 ? 'CAROUSEL' : 'PHOTO');

// `media` are the listing's edited photos and videos in no post yet.
export const planDrafts = (media: readonly NewMedia[], open: readonly OpenDraft[]): DraftPlan => {
  const plan: DraftPlan = { create: [], extend: [] };
  const sorted = [...media].sort(byAge);

  for (const video of sorted.filter((m) => m.kind === 'VIDEO')) {
    plan.create.push({ firstMediaId: video.id, postType: videoFit(video.widthPx, video.heightPx, video.durationSeconds), mediaIds: [video.id] });
  }

  let photos = sorted.filter((m) => m.kind === 'PHOTO').map((m) => m.id);
  const openPhotoDraft = open.find((draft) => (draft.postType === 'PHOTO' || draft.postType === 'CAROUSEL') && draft.mediaIds.length < MAX_PHOTOS_PER_POST);
  if (openPhotoDraft && photos.length) {
    const room = MAX_PHOTOS_PER_POST - openPhotoDraft.mediaIds.length;
    const added = photos.slice(0, room);
    photos = photos.slice(room);
    plan.extend.push({ postId: openPhotoDraft.id, postType: photoShape(openPhotoDraft.mediaIds.length + added.length), mediaIds: added });
  }
  for (let at = 0; at < photos.length; at += MAX_PHOTOS_PER_POST) {
    const group = photos.slice(at, at + MAX_PHOTOS_PER_POST);
    plan.create.push({ firstMediaId: group[0], postType: photoShape(group.length), mediaIds: group });
  }
  return plan;
};

// A draft's version for the القرارات queue: what Mohamed saw (the caption, the files in it, the last publish
// error). FNV-1a, so a long caption makes a short version and an edit to it makes another.
export const draftVersion = (caption: string | null, mediaIds: readonly string[], publishError: string | null): string => {
  const input = `${[...mediaIds].sort().join(',')}|${caption ?? ''}|${publishError ?? ''}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${mediaIds.length}-${hash.toString(16)}`;
};
