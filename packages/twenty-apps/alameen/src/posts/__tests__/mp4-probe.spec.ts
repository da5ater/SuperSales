import { describe, expect, it } from 'vitest';

import { createMp4Probe } from 'src/posts/mp4-probe';
import { chunked, movie } from 'src/posts/__tests__/mp4';

const probe = (bytes: Uint8Array, chunkSize = 7) => {
  const prober = createMp4Probe();
  for (const chunk of chunked(bytes, chunkSize)) prober.push(chunk);
  return prober.result();
};

describe('createMp4Probe', () => {
  it('reads length, picture, frame rate and codecs with the index after the media data', () => {
    expect(probe(movie({ seconds: 30, width: 1080, height: 1920, fps: 30 }))).toEqual({
      container: 'mp4',
      durationSeconds: 30,
      video: { codec: 'avc1', width: 1080, height: 1920, fps: 30 },
      audio: { codec: 'mp4a' },
    });
  });

  it('gives the same answer whatever the chunk size, the index first or last, and a 64-bit mdat', () => {
    const expected = probe(movie({ seconds: 12, width: 720, height: 1280, fps: 25 }), 1 << 20);
    for (const size of [1, 3, 8, 16, 4096]) {
      expect(probe(movie({ seconds: 12, width: 720, height: 1280, fps: 25 }), size)).toEqual(expected);
      expect(probe(movie({ seconds: 12, width: 720, height: 1280, fps: 25, moovFirst: true }), size)).toEqual(expected);
      expect(probe(movie({ seconds: 12, width: 720, height: 1280, fps: 25, largeMdat: true }), size)).toEqual(expected);
    }
  });

  it('shows a phone clip stored landscape with a quarter turn as portrait', () => {
    expect(probe(movie({ seconds: 10, width: 1920, height: 1080, fps: 30, quarterTurns: 1 }))?.video).toMatchObject({ width: 1080, height: 1920 });
  });

  it('names a QuickTime file mov, and a clip with no sound has no audio', () => {
    const result = probe(movie({ brand: 'qt  ', seconds: 5, width: 1080, height: 1920, fps: 60, audioCodec: null }));
    expect(result).toMatchObject({ container: 'mov', audio: null, video: { fps: 60 } });
  });

  it('answers null for a file that is not MP4 or MOV, or has no index', () => {
    expect(probe(new TextEncoder().encode('\x89PNG\r\n\x1a\n not a movie at all'))).toBeNull();
    const truncated = movie({ seconds: 5, width: 1080, height: 1920, fps: 30 });
    expect(probe(truncated.slice(0, truncated.length - 40))).toBeNull();
  });
});
