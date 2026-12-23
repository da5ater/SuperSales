export type Row = Readonly<Record<string, unknown>>;

// The columns a media row needs for the gate: set by viviaQuery, required by the type.
export type MediaRow = Row & {
  id: string;
  listingId: string | null;
  visibility: string;
  kind: string;
  stage: string;
  shot: string | null;
  checksum: string | null;
  deletedAt: string | null;
  file: readonly unknown[] | null;
};

// A file Vivia may send: on this listing, public, hashed (so its duplicate check ran), live, with a file,
// and never a paper scan, even one marked public by mistake.
export const isViviaMedia = (media: MediaRow, listingId: string): boolean =>
  media.listingId === listingId &&
  media.visibility === 'PUBLIC' &&
  !!media.checksum?.trim() &&
  media.deletedAt === null &&
  (media.file?.length ?? 0) > 0 &&
  media.kind !== 'DOCUMENT' &&
  media.shot !== 'PAPERS';

