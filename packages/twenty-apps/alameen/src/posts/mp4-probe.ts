// Reads what Facebook checks (length, picture size, frame rate, codecs) from an MP4 or MOV file as it streams
// past, so a 300 MB video is never held in memory: only its `moov` box (the index, a few MB at most) is kept,
// and the media data is skipped. Pure and incremental: push() every chunk, then result().

export type VideoProbe = {
  // 'mov' for QuickTime files (brand `qt  `), 'mp4' for every other ISO file.
  container: 'mp4' | 'mov';
  durationSeconds: number | null;
  // The picture as shown, rotation applied: a phone's portrait clip stored landscape with a 90° matrix is portrait.
  video: { codec: string; width: number; height: number; fps: number | null } | null;
  audio: { codec: string } | null;
};

// A moov larger than this is not a real index: the file is treated as unreadable rather than buffered.
const MAX_MOOV_BYTES = 64 * 1024 * 1024;
// The top-level boxes an ISO file may start with; anything else is not MP4 or MOV.
const FIRST_BOXES = new Set(['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot', 'uuid']);

type Box = { type: string; start: number; end: number };

const typeAt = (bytes: Uint8Array, at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);

// The child boxes of bytes[start, end).
const childrenOf = (view: DataView, bytes: Uint8Array, start: number, end: number): Box[] => {
  const boxes: Box[] = [];
  let at = start;
  while (at + 8 <= end) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > end) break;
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) break;
    boxes.push({ type: typeAt(bytes, at + 4), start: at + header, end: at + size });
    at += size;
  }
  return boxes;
};

const child = (view: DataView, bytes: Uint8Array, box: Box | undefined, type: string) =>
  box ? childrenOf(view, bytes, box.start, box.end).find((b) => b.type === type) : undefined;

// timescale and duration of an mvhd or mdhd box, which share this layout after version and flags.
const timing = (view: DataView, box: Box | undefined) => {
  if (!box || box.end - box.start < 24) return null;
  const version = view.getUint8(box.start);
  const timescale = view.getUint32(box.start + (version === 1 ? 20 : 12));
  const duration = version === 1 ? Number(view.getBigUint64(box.start + 24)) : view.getUint32(box.start + 16);
  return timescale > 0 ? { timescale, duration, seconds: duration / timescale } : null;
};

// A trak's kind ('vide', 'soun', ...), codec, shown size and frame rate.
const readTrack = (view: DataView, bytes: Uint8Array, trak: Box) => {
  const mdia = child(view, bytes, trak, 'mdia');
  const hdlr = child(view, bytes, mdia, 'hdlr');
  const handler = hdlr && hdlr.end - hdlr.start >= 12 ? typeAt(bytes, hdlr.start + 8) : null;
  const stbl = child(view, bytes, child(view, bytes, mdia, 'minf'), 'stbl');
  const stsd = child(view, bytes, stbl, 'stsd');
  // The first sample entry: version and flags, entry count, then the entry's size and its format.
  const codec = stsd && stsd.end - stsd.start >= 16 ? typeAt(bytes, stsd.start + 12) : null;

  const mdhd = timing(view, child(view, bytes, mdia, 'mdhd'));
  const stts = child(view, bytes, stbl, 'stts');
  let samples = 0;
  if (stts && stts.end - stts.start >= 8) {
    const count = view.getUint32(stts.start + 4);
    for (let index = 0; index < count && stts.start + 8 + index * 8 + 8 <= stts.end; index++) samples += view.getUint32(stts.start + 8 + index * 8);
  }
  const fps = mdhd && mdhd.seconds > 0 && samples > 0 ? Math.round((samples / mdhd.seconds) * 100) / 100 : null;

  // tkhd ends with its 3x3 matrix (36 bytes) and width and height in 16.16 fixed point.
  const tkhd = child(view, bytes, trak, 'tkhd');
  let width = 0;
  let height = 0;
  if (tkhd && tkhd.end - tkhd.start >= 84) {
    width = view.getUint32(tkhd.end - 8) / 65536;
    height = view.getUint32(tkhd.end - 4) / 65536;
    const a = view.getInt32(tkhd.end - 44) / 65536;
    const b = view.getInt32(tkhd.end - 40) / 65536;
    const quarterTurns = Math.round(Math.atan2(b, a) / (Math.PI / 2));
    if (quarterTurns % 2 !== 0) [width, height] = [height, width];
  }
  return { handler, codec, fps, width: Math.round(width), height: Math.round(height), seconds: mdhd?.seconds ?? null };
};

export const readMoov = (moov: Uint8Array, container: VideoProbe['container']): VideoProbe => {
  const view = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const root: Box = { type: 'moov', start: 0, end: moov.byteLength };
  const movie = timing(view, child(view, moov, root, 'mvhd'));
  const tracks = childrenOf(view, moov, 0, moov.byteLength)
    .filter((box) => box.type === 'trak')
    .map((trak) => readTrack(view, moov, trak));
  const video = tracks.find((track) => track.handler === 'vide');
  const audio = tracks.find((track) => track.handler === 'soun');
  return {
    container,
    durationSeconds: movie ? Math.round(movie.seconds * 100) / 100 : (video?.seconds ?? null),
    video: video?.codec ? { codec: video.codec, width: video.width, height: video.height, fps: video.fps } : null,
    audio: audio?.codec ? { codec: audio.codec } : null,
  };
};

// Feeds the file's bytes in order; result() is null when the file is not MP4 or MOV, or has no index.
export const createMp4Probe = () => {
  let header = new Uint8Array(0);
  // Bytes of the current box still to skip or collect.
  let remaining = 0;
  let collecting: { type: string; parts: Uint8Array[]; size: number } | null = null;
  let toEnd = false;
  let first = true;
  let invalid = false;
  let brand: string | null = null;
  let moov: Uint8Array | null = null;

  const finishBox = () => {
    if (!collecting) return;
    const bytes = new Uint8Array(collecting.size);
    let at = 0;
    for (const part of collecting.parts) {
      bytes.set(part, at);
      at += part.length;
    }
    if (collecting.type === 'moov') moov = bytes;
    if (collecting.type === 'ftyp' && bytes.length >= 4) brand = typeAt(bytes, 0);
    collecting = null;
  };

  const push = (chunk: Uint8Array) => {
    let at = 0;
    while (at < chunk.length && !invalid && !toEnd) {
      if (remaining > 0) {
        const take = Math.min(remaining, chunk.length - at);
        if (collecting) {
          collecting.parts.push(chunk.slice(at, at + take));
        }
        remaining -= take;
        at += take;
        if (remaining === 0) finishBox();
        continue;
      }
      // Gather a box header: 8 bytes, or 16 for a 64-bit size.
      const need = header.length >= 8 && new DataView(header.buffer).getUint32(0) === 1 ? 16 : 8;
      const take = Math.min(need - header.length, chunk.length - at);
      const grown = new Uint8Array(header.length + take);
      grown.set(header);
      grown.set(chunk.subarray(at, at + take), header.length);
      header = grown;
      at += take;
      if (header.length < need) continue;
      if (need === 8 && new DataView(header.buffer).getUint32(0) === 1) continue;

      const view = new DataView(header.buffer);
      const type = typeAt(header, 4);
      const size = need === 16 ? Number(view.getBigUint64(8)) : view.getUint32(0);
      header = new Uint8Array(0);
      if (first && !FIRST_BOXES.has(type)) {
        invalid = true;
        break;
      }
      first = false;
      if (size === 0) {
        // The last box runs to the end of the file: an index here would need the whole file, so it is skipped.
        toEnd = true;
        break;
      }
      if (size < need) {
        invalid = true;
        break;
      }
      remaining = size - need;
      if (type === 'moov' || type === 'ftyp') {
        if (remaining > MAX_MOOV_BYTES) {
          invalid = true;
          break;
        }
        collecting = { type, parts: [], size: remaining };
        if (remaining === 0) finishBox();
      }
    }
  };

  const result = (): VideoProbe | null => (invalid || moov === null ? null : readMoov(moov, brand === 'qt  ' ? 'mov' : 'mp4'));

  return { push, result };
};
