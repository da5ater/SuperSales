import { createRequire } from 'node:module';

import type Sharp from 'sharp';

// sharp loads a native binary, which esbuild cannot bundle. Required through createRequire, it is opaque to
// the bundler and resolves at run time from the app's production dependencies, which Twenty installs next to
// the function (the deps layer).
const loadSharp = (): typeof Sharp => {
  const sharp: typeof Sharp = createRequire(import.meta.url)('sharp');
  // One function run, one photo: no thread pool and no cache to hold memory between photos.
  sharp.concurrency(1);
  sharp.cache(false);
  return sharp;
};

export const THUMBNAIL_PX = 480;

// A WebP no larger than 480 px on its long side, turned upright by its EXIF orientation, and the photo's own
// upright size.
export const makeThumbnail = async (bytes: Uint8Array) => {
  const sharp = loadSharp();
  const { width = 0, height = 0, orientation = 1 } = await sharp(bytes).metadata();
  const turned = orientation >= 5;
  const webp = await sharp(bytes)
    .rotate()
    .resize(THUMBNAIL_PX, THUMBNAIL_PX, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 70 })
    .toBuffer();

  return { webp, widthPx: turned ? height : width, heightPx: turned ? width : height };
};
