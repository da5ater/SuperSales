import { deflateSync } from 'node:zlib';

import Sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { makeThumbnail, THUMBNAIL_PX } from 'src/media/thumbnail';

// A solid-colour RGB image, encoded by sharp itself.
const image = (width: number, height: number, format: 'png' | 'jpeg' = 'png', orientation?: number) => {
  const base = Sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } });
  return (format === 'png' ? base.png() : base.jpeg().withMetadata(orientation ? { orientation } : {})).toBuffer();
};

describe('makeThumbnail', () => {
  it('makes a WebP at most 480 px on its long side and reads the photo size', async () => {
    const { webp, widthPx, heightPx } = await makeThumbnail(await image(1600, 900));
    const out = await Sharp(webp).metadata();

    expect(out.format).toBe('webp');
    expect([out.width, out.height]).toEqual([THUMBNAIL_PX, 270]);
    expect([widthPx, heightPx]).toEqual([1600, 900]);
    expect(webp.length).toBeLessThan(40 * 1024);
  });

  it('never enlarges a small photo', async () => {
    const out = await Sharp((await makeThumbnail(await image(200, 100))).webp).metadata();
    expect([out.width, out.height]).toEqual([200, 100]);
  });

  it('turns a photo upright by its EXIF orientation, size included', async () => {
    const { webp, widthPx, heightPx } = await makeThumbnail(await image(800, 400, 'jpeg', 6));
    const out = await Sharp(webp).metadata();

    expect([widthPx, heightPx]).toEqual([400, 800]);
    expect([out.width, out.height]).toEqual([240, THUMBNAIL_PX]);
  });

  it('fails on bytes that are no image', async () => {
    await expect(makeThumbnail(deflateSync(Buffer.from('not an image')))).rejects.toThrow();
  });
});
