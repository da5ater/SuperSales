import { describe, expect, it } from 'vitest';

import { type GalleryRow, galleryPhotos } from 'src/media/gallery';

const row = (id: string, fields: Partial<GalleryRow> = {}): GalleryRow => ({
  id,
  name: id,
  shot: 'KITCHEN',
  sortOrder: null,
  createdAt: '2026-01-01T00:00:00Z',
  file: [{ url: `https://files/${id}`, label: `${id}.png` }],
  thumbnail: [{ url: `https://thumbs/${id}` }],
  widthPx: 16,
  heightPx: 16,
  ...fields,
});

const ids = (rows: GalleryRow[]) => galleryPhotos(rows).map((photo) => photo.id);

describe('galleryPhotos', () => {
  it('should order by shot, then sortOrder, then createdAt', () => {
    expect(
      ids([
        row('kitchen-late', { createdAt: '2026-02-01T00:00:00Z' }),
        row('bath', { shot: 'BATH' }),
        row('kitchen-second', { sortOrder: 2 }),
        row('living', { shot: 'LIVING_ROOM' }),
        row('kitchen-first', { sortOrder: 1 }),
        row('kitchen-early', { createdAt: '2025-12-01T00:00:00Z' }),
      ]),
    ).toEqual(['living', 'kitchen-first', 'kitchen-second', 'kitchen-early', 'kitchen-late', 'bath']);
  });

  it('should put a photo with no shot or no sortOrder last', () => {
    expect(ids([row('none', { shot: null }), row('unordered'), row('ordered', { sortOrder: 5 }), row('living', { shot: 'LIVING_ROOM' })])).toEqual([
      'living',
      'ordered',
      'unordered',
      'none',
    ]);
  });

  it('should drop paper scans and rows with no file', () => {
    expect(ids([row('paper', { shot: 'PAPERS' }), row('empty', { file: [] }), row('null', { file: null }), row('no-url', { file: [{ url: null }] }), row('ok')])).toEqual(['ok']);
  });

  it('should fall back to the full photo while there is no thumbnail', () => {
    const [photo, other] = galleryPhotos([row('a', { thumbnail: null, sortOrder: 1 }), row('b', { thumbnail: [], sortOrder: 2 })]);
    expect(photo.thumbnailUrl).toBe('https://files/a');
    expect(other.thumbnailUrl).toBe('https://files/b');
    expect(galleryPhotos([row('c')])[0]).toMatchObject({ thumbnailUrl: 'https://thumbs/c', fullUrl: 'https://files/c' });
  });

  it('should name a photo by its name, then its file label, then its shot', () => {
    const [named, labelled, shot, bare] = galleryPhotos([
      row('a', { name: '  مطبخ ١ ', sortOrder: 1 }),
      row('b', { name: ' ', sortOrder: 2 }),
      row('c', { name: null, file: [{ url: 'https://files/c' }], sortOrder: 3 }),
      row('d', { name: null, shot: null, file: [{ url: 'https://files/d' }] }),
    ]);
    expect([named.name, labelled.name, shot.name, bare.name]).toEqual(['مطبخ ١', 'b.png', 'المطبخ', '']);
    expect(shot.shotLabel).toBe('المطبخ');
  });
});
