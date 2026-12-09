// The media-file function's decisions, pure: what to do with one Media given what is stored, the sha256 of
// its file, and the other Media holding that hash, if any (src/logic-functions/media-file.logic-function.ts
// does the I/O). Only checksum, thumbnail, widthPx and heightPx are ever written, never what a person typed.

export type StoredMedia = {
  id: string;
  name: string | null;
  kind: string;
  deletedAt: string | null;
  file: readonly { fileId: string; label?: string; url?: string | null }[] | null;
  checksum: string | null;
  thumbnail: readonly { fileId: string }[] | null;
};

// Before hashing: a destroyed or trashed media is left as it is (a trashed one keeps its checksum, so the
// same bytes uploaded again bring it back); a live one with no file loses its derived fields.
export type BeforeHash = 'skip' | 'clear' | 'nothing' | 'hash';

export const beforeHash = (media: StoredMedia | null): BeforeHash => {
  if (media === null || media.deletedAt !== null) return 'skip';
  if ((media.file?.length ?? 0) > 0) return 'hash';
  return media.checksum !== null || (media.thumbnail?.length ?? 0) > 0 ? 'clear' : 'nothing';
};

export const needsThumbnail = (media: StoredMedia) => media.kind === 'PHOTO' && (media.thumbnail?.length ?? 0) === 0;

// After hashing, with `twin` the other media (live or trashed) whose checksum is this hash:
// unchanged  nothing to write (a rerun lands here);
// keep       this media is the first with these bytes: write the checksum, and a thumbnail if it is a photo
//            without one;
// duplicate  the bytes are already on file: bring the twin back if it is trashed, then destroy this one,
//            which is what deletes its stored file.
export type AfterHash =
  | { step: 'unchanged' }
  | { step: 'keep'; writeChecksum: boolean; thumbnail: boolean }
  | { step: 'duplicate'; twinId: string; restoreTwin: boolean };

export const afterHash = (media: StoredMedia, hash: string, twin: { id: string; deletedAt: string | null } | null): AfterHash => {
  if (twin !== null) return { step: 'duplicate', twinId: twin.id, restoreTwin: twin.deletedAt !== null };
  const writeChecksum = media.checksum !== hash;
  const thumbnail = needsThumbnail(media);
  return writeChecksum || thumbnail ? { step: 'keep', writeChecksum, thumbnail } : { step: 'unchanged' };
};

// The duplicate's task: one per destroyed media, whatever the reruns.
export const DUPLICATE_TASK_TITLE = 'صورة مكررة اتشالت';
export const duplicateTaskKey = (duplicateId: string) => `mediaDuplicate.${duplicateId}`;
