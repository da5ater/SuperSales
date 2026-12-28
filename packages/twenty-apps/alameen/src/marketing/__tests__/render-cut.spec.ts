import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { type Asset } from 'src/marketing/media-contract';
import { createRenderedMedia } from 'src/marketing/render-cut';
import { createMp4Probe } from 'src/posts/mp4-probe';

const edit = { shots: ['red', 'blue'], photos: [], start: 0.5, end: 4, cover: 3.99, subtitle: 'شقة في وسط البلد' };
const shots: Asset[] = ['blue', 'red'].map((id) => ({ id, name: id, fileId: id, url: id, kind: 'VIDEO', stage: 'RAW', durationSeconds: 2 }));

it('rejects invalid timing, control sequences and shots outside the library before downloading', async () => {
  const download = vi.fn();
  const api = { download } as unknown as Api;
  for (const change of [{ cover: 4 }, { end: Infinity }, { start: -1 }, { subtitle: '{\\p1}' }, { shots: ['other'] }]) {
    await expect(createRenderedMedia(api, 'listing', { ...edit, ...change }, shots)).rejects.toThrow();
  }
  expect(download).not.toHaveBeenCalled();
});

const ffmpeg = (args: string[], input?: Buffer) => execFileSync('ffmpeg', ['-v', 'error', ...args, 'pipe:1'], { input, maxBuffer: 4_000_000 });

const shot = (color: string, sound: boolean) => ffmpeg([
  '-f', 'lavfi', '-i', `color=c=${color}:s=320x240:r=30:d=2`,
  ...(sound ? ['-f', 'lavfi', '-i', 'sine=d=2'] : []),
  '-c:v', 'libx264', '-threads', '1', '-movflags', 'frag_keyframe', '-f', 'mp4',
]);

it.skipIf(spawnSync('ffmpeg', ['-version']).error).each([0, 3.99])('trims in shot order, burns captions and the cover, keeps audio and reuses identical private output at cover %s', async (cover) => {
  const cut = { ...edit, cover, start: cover === 0 ? 0 : edit.start };
  const files = new Map([['red', shot('red', true)], ['blue', shot('blue', false)]]);
  const uploadFile = vi.fn(async (bytes: Buffer<ArrayBuffer>) => { files.set('out', bytes); return 'out'; });
  const createMany = vi.fn(async () => 1);
  const readWhereIn = vi.fn().mockResolvedValue([]);
  const api = {
    download: async (url: string) => new Response(files.get(url)).body,
    readWhereIn, uploadFile, createMany,
  } as unknown as Api;
  const id = await createRenderedMedia(api, 'listing', cut, shots);
  const bytes = files.get('out')!;
  const checksum = createHash('sha256').update(bytes).digest('hex');
  expect(createMany).toHaveBeenCalledWith('Media', 'Medias', [expect.objectContaining({
    id, listingId: 'listing', stage: 'EDITED', visibility: 'INTERNAL', checksum, specIssues: null,
  })]);
  const probe = createMp4Probe();
  probe.push(bytes);
  expect(probe.result()).toMatchObject({ video: { width: 720, height: 1280 }, audio: { codec: 'mp4a' }, durationSeconds: cut.end - cut.start });
  const frame = (time: number) => ffmpeg(['-i', 'pipe:0', '-ss', String(time), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24'], bytes);
  expect(frame(0)[cover === 0 ? 0 : 2]).toBeGreaterThan(220);
  const first = frame(0.5);
  expect(first[0]).toBeGreaterThan(220);
  expect(first.subarray(720 * 900 * 3).some((c, i) => i % 3 === 1 && c > 200)).toBe(true);
  expect(frame(2.25)[2]).toBeGreaterThan(220);
  readWhereIn.mockResolvedValue([{ id }]);
  const media: Asset[] = [...shots, { ...shots[0], id, url: 'out', stage: 'EDITED' }];
  expect(await createRenderedMedia(api, 'listing', cut, media)).toBe(id);
  expect(readWhereIn).toHaveBeenLastCalledWith('medias', 'id', 'checksum', [checksum], expect.any(String));
  await expect(createRenderedMedia(api, 'listing', cut, shots)).rejects.toThrow();
  expect(uploadFile).toHaveBeenCalledTimes(1);
});
