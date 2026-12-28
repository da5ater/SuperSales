import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

import { type Api } from 'src/command-center/contract';
import { MEDIA, uid } from 'src/ids';
import { WITH_DELETED } from 'src/jobs/api';
import { type Asset, type Edit } from 'src/marketing/media-contract';
import { createMp4Probe } from 'src/posts/mp4-probe';
import { FACEBOOK, videoIssues } from 'src/posts/specs';

type Segment = { file: string; seek: number; seconds: number; audio: boolean };

const prepare = async (api: Api, dir: string, edit: Edit, media: Asset[], signal: AbortSignal) => {
  const segments: Segment[] = [];
  let remaining = FACEBOOK.maxVideoBytes;
  let position = 0;
  let cover: { file: string; seek: number } | undefined;
  for (const id of edit.shots) {
    const source = media.find((asset) => asset.id === id && asset.kind === 'VIDEO');
    if (!source) throw new Error('Missing shot');
    const probe = createMp4Probe();
    const file = `shot-${segments.length}.mp4`;
    const stream = await api.download(source.url);
    await pipeline(stream as unknown as AsyncIterable<Uint8Array>, async function* (chunks) {
      for await (const chunk of chunks) {
        remaining -= chunk.length;
        if (remaining < 0) throw new Error('Shoot too large');
        probe.push(chunk);
        yield chunk;
      }
    }, createWriteStream(join(dir, file)), { signal });
    const info = probe.result();
    if (!info?.video || !info.durationSeconds) throw new Error('Expected MP4 or MOV');
    const seek = Math.max(0, edit.start - position);
    const seconds = Math.min(info.durationSeconds, edit.end - position) - seek;
    if (seconds > 0) {
      segments.push({ file, seek, seconds, audio: !!info.audio });
      if (edit.cover >= position && edit.cover < position + info.durationSeconds) {
        cover = { file, seek: edit.cover - position };
      }
    }
    position += info.durationSeconds;
    if (position >= edit.end) break;
  }
  if (!cover || edit.end > position + 0.01) throw new Error('Trim or cover outside recording');
  return { segments, cover };
};

const render = async (api: Api, dir: string, edit: Edit, media: Asset[]) => {
  const signal = AbortSignal.timeout(120_000);
  const { segments, cover } = await prepare(api, dir, edit, media, signal);
  // User text stays out of the filter graph. Libass shapes and wraps Arabic.
  const subtitle = edit.subtitle.replace(/\r?\n/g, '\\N');
  await writeFile(join(dir, 'caption.ass'), `[Script Info]
ScriptType: v4.00+
PlayResX: 720
PlayResY: 1280
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,52,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,0,2,50,50,180,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:01:31.00,Default,,0,0,0,,${subtitle}
`);
  const input = ({ seek, file }: { seek: number; file: string }) => [
    '-ss', seek.toFixed(6), '-protocol_whitelist', 'file', '-f', 'mov', '-enable_drefs', '0', '-threads', '1', '-i', file,
  ];
  const vertical = 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,format=yuv420p';
  const coverStart = Math.max(0, cover.seek - 0.2);
  const coverEnd = (cover.seek - coverStart + 0.00001).toFixed(6);
  const run = (args: string[]) => promisify(execFile)('ffmpeg', [
    '-nostdin', '-v', 'error', '-xerror', ...args,
  ], { cwd: dir, signal, killSignal: 'SIGKILL', env: { PATH: process.env.PATH } });
  await run([
    ...input({ ...cover, seek: coverStart }), '-vf', `trim=end=0.4,select='eq(n,0)+lte(t,${coverEnd})',${vertical},reverse`,
    '-frames:v', '1', '-threads', '1', 'cover.png',
  ]);
  const filters = segments.flatMap(({ seconds, audio }, i) => [
    `[${i}:v]trim=duration=${seconds.toFixed(6)},setpts=PTS-STARTPTS,fps=30,${vertical}[v${i}]`,
    (audio ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,apad` : 'anullsrc=r=48000:cl=stereo') +
      `,atrim=duration=${seconds.toFixed(6)},asetpts=PTS-STARTPTS[a${i}]`,
  ]);
  filters.push(
    segments.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${segments.length}:v=1:a=1[cut][sound]`,
    `[${segments.length}:v]format=yuv420p[cover]`,
    "[cut][cover]overlay=enable='lt(t,0.01)',ass=caption.ass[out]",
  );
  await run([
    ...segments.flatMap(input), '-i', 'cover.png',
    '-filter_complex_threads', '2', '-filter_complex', filters.join(';'), '-map', '[out]', '-map', '[sound]',
    '-map_metadata', '-1', '-map_chapters', '-1', '-t', (edit.end - edit.start).toFixed(6),
    '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '20', '-maxrate', '6M', '-bufsize', '6M',
    '-r', '30', '-c:a', 'aac', '-movflags', '+faststart', 'cut.mp4',
  ]);
  return readFile(join(dir, 'cut.mp4'));
};

export const createRenderedMedia = async (api: Api, listingId: string, edit: Edit, media: Asset[]) => {
  const { shots, start, end, cover, subtitle } = edit;
  if (!shots.length || shots.length > 8 || ![start, end, cover].every(Number.isFinite) ||
      start < 0 || end - start < 0.1 || end - start > FACEBOOK.reelMaxSeconds || cover < start || cover >= end ||
      subtitle.length > 150 || subtitle.includes('\0') || /[{}\\]|\r(?!\n)/u.test(subtitle)) throw new Error('Unsupported cut');
  const dir = await mkdtemp(join(tmpdir(), 'shoot-'));
  const bytes = await render(api, dir, edit, media).finally(() => rm(dir, { recursive: true, force: true }));
  const checksum = createHash('sha256').update(bytes).digest('hex');
  const existing = await api.readWhereIn<{ id: string }>('medias', 'id', 'checksum', [checksum], WITH_DELETED);
  if (existing.length) {
    const twin = media.find((asset) => asset.id === existing[0].id && asset.stage === 'EDITED' && asset.kind === 'VIDEO');
    if (!twin || existing.length !== 1) throw new Error('Export already stored elsewhere');
    const hash = createHash('sha256');
    for await (const chunk of await api.download(twin.url) as unknown as AsyncIterable<Uint8Array>) hash.update(chunk);
    if (hash.digest('hex') !== checksum) throw new Error('Export has changed');
    return twin.id;
  }
  const probe = createMp4Probe();
  probe.push(bytes);
  const info = probe.result();
  if (!info?.video || !info.durationSeconds || Math.abs(info.durationSeconds - (end - start)) > 0.1) throw new Error('Incomplete render');
  const id = uid(`marketing.export.${listingId}.${checksum}`);
  const name = `نسخة ${checksum.slice(0, 8)}`;
  const label = `${name}.mp4`;
  const fileId = await api.uploadFile(bytes, label, 'video/mp4', MEDIA.field.file);
  await api.createMany('Media', 'Medias', [{
    id, name, listingId, checksum, kind: 'VIDEO', stage: 'EDITED', visibility: 'INTERNAL', file: [{ fileId, label }],
    widthPx: info.video.width, heightPx: info.video.height, durationSeconds: Math.round(info.durationSeconds),
    specIssues: videoIssues(info, bytes.length).join('\n') || null,
  }]);
  return id;
};
