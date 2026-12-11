// The media-file function's decisions, pure: what to do with one Media given what is stored, the sha256 of
// its file, and the other Media holding that hash, if any (src/logic-functions/media-file.logic-function.ts
// does the I/O). Only checksum, thumbnail, widthPx and heightPx are ever written, never what a person typed.

import { isolate } from 'src/command-center/emit';

export type StoredMedia = {
  id: string;
  name: string | null;
  kind: string;
  deletedAt: string | null;
  listingId: string | null;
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

// After hashing, with `twin` the other media (live or trashed) whose checksum is this hash, and `sent` whether
// this media was ever sent to someone (a MediaSend row):
// unchanged  nothing to write (a rerun lands here);
// keep       this media is the first with these bytes: write the checksum, and make a photo's thumbnail when
//            it has none or its file was replaced (the old thumbnail and size describe the old picture);
// duplicate  the bytes are already on file: bring the twin back if it is trashed, then destroy this one,
//            which is what deletes its stored file. A media that was sent is never destroyed (that would take
//            its send history with it): it stays, with no checksum, so Vivia never sends the same bytes twice.
export type AfterHash =
  | { step: 'unchanged' }
  | { step: 'keep'; writeChecksum: boolean; thumbnail: boolean }
  | { step: 'duplicate'; twinId: string; restoreTwin: boolean; destroy: boolean };

export const afterHash = (
  media: StoredMedia,
  hash: string,
  twin: { id: string; deletedAt: string | null } | null,
  sent: boolean,
): AfterHash => {
  if (twin !== null) return { step: 'duplicate', twinId: twin.id, restoreTwin: twin.deletedAt !== null, destroy: !sent };
  const writeChecksum = media.checksum !== hash;
  const thumbnail = media.kind === 'PHOTO' && (writeChecksum || (media.thumbnail?.length ?? 0) === 0);
  return writeChecksum || thumbnail ? { step: 'keep', writeChecksum, thumbnail } : { step: 'unchanged' };
};

// The media already on file with the same bytes.
export type Twin = { id: string; deletedAt: string | null; name: string | null; listingId: string | null; listing: { name: string | null } | null };

// The duplicate's task: one per duplicate media, whatever the reruns. It names the media kept, and, since no
// function ever writes the listing a person chose, says so when the kept one is on another listing or none.
export const DUPLICATE_TASK_TITLE = 'صورة مكررة اتشالت';
export const SENT_DUPLICATE_TASK_TITLE = 'صورة مكررة فضلت عشان اتبعتت';
export const duplicateTaskKey = (duplicateId: string) => `mediaDuplicate.${duplicateId}`;

// A person-typed name inside Arabic text, kept as one run (Markdown drops <bdi>, not Unicode isolates); in the
// body with Markdown's characters escaped, so `*` or `[x](y)` stay text.
const inMarkdown = (name: string) => isolate(name.replace(/[\\`*_[\]()#|<>~!]/g, '\\$&'));

export const duplicateTask = (media: StoredMedia, twin: Twin, destroyed: boolean) => {
  const heading = destroyed ? DUPLICATE_TASK_TITLE : SENT_DUPLICATE_TASK_TITLE;
  const name = (media.name ?? media.file?.[0]?.label ?? '').trim();
  const kept = inMarkdown(twin.name ?? '');
  const onOtherListing = media.listingId !== null && twin.listingId !== media.listingId;
  const lines = [
    destroyed
      ? `الملف ده كان مرفوع قبل كده باسم ${kept}، فالنسخة الجديدة اتشالت وفضل القديم (مربوط بالمهمة دي).`
      : `الملف ده نفس ${kept} اللي مرفوع قبل كده. متشالش عشان اتبعت لعملاء قبل كده، بس فيفيا مش هتبعته تاني: هتبعت ${kept} بداله.`,
    ...(onOtherListing
      ? [
          twin.listingId === null
            ? 'الصورة دي مش متحطة على أي عرض، حطّ لها العرض لو عايزها هنا'
            : `الصورة دي موجودة على عرض ${inMarkdown(twin.listing?.name ?? '')}، غيّر العرض بتاعها لو عايزها هنا`,
        ]
      : []),
  ];
  return {
    title: name ? `${heading}: ${isolate(name)}` : heading,
    markdown: lines.join('\n\n'),
    // The listing the duplicate was on, which the task also targets so "هنا" is where it shows.
    listingId: onOtherListing ? media.listingId : null,
  };
};
