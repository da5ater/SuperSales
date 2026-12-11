import { shotLabel, shotRank } from 'src/media/shots';

// What the listing gallery shows: the public photos of one listing, as the browser loads them.

type FileValue = { url?: string | null; label?: string }[] | null;

export type GalleryRow = {
  id: string;
  name: string | null;
  shot: string | null;
  sortOrder: number | null;
  createdAt: string;
  file: FileValue;
  thumbnail: { url?: string | null }[] | null;
  widthPx: number | null;
  heightPx: number | null;
};

export type GalleryPhoto = {
  id: string;
  name: string;
  shot: string | null;
  shotLabel: string | null;
  thumbnailUrl: string;
  fullUrl: string;
  widthPx: number | null;
  heightPx: number | null;
};

// Infinity - Infinity is NaN, so two unordered photos need their own case.
const compareOrder = (a: number | null, b: number | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b);

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const galleryPhotos = (rows: readonly GalleryRow[]): GalleryPhoto[] =>
  rows
    // A paper scan is never shown to a buyer, as with Vivia.
    .filter((row) => row.shot !== 'PAPERS' && row.file?.[0]?.url)
    .sort(
      (a, b) =>
        shotRank(a.shot) - shotRank(b.shot) ||
        compareOrder(a.sortOrder, b.sortOrder) ||
        compareText(a.createdAt, b.createdAt) ||
        compareText(a.id, b.id),
    )
    .map((row) => {
      const fullUrl = row.file?.[0]?.url as string;
      const label = shotLabel(row.shot);
      return {
        id: row.id,
        name: row.name?.trim() || row.file?.[0]?.label || label || '',
        shot: row.shot,
        shotLabel: label,
        // The thumbnail is made a few seconds after the upload; until then the full photo stands in.
        thumbnailUrl: row.thumbnail?.[0]?.url || fullUrl,
        fullUrl,
        widthPx: row.widthPx,
        heightPx: row.heightPx,
      };
    });
