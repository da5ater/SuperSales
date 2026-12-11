// Builds small ISO-BMFF files for the tests: the boxes the probe reads, with real layouts.

const u32 = (value: number) => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value >>> 0);
  return bytes;
};
const u64 = (value: number) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value));
  return bytes;
};
const ascii = (text: string) => new TextEncoder().encode(text);
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
export const box = (type: string, ...payload: Uint8Array[]) => {
  const body = concat(...payload);
  return concat(u32(body.length + 8), ascii(type), body);
};
// A box with a 64-bit size, as cameras write a big mdat.
export const largeBox = (type: string, body: Uint8Array) => concat(u32(1), ascii(type), u64(body.length + 16), body);

const fullBox = (type: string, ...payload: Uint8Array[]) => box(type, u32(0), ...payload);
const zeros = (length: number) => new Uint8Array(length);

// mvhd/mdhd version 0: creation, modification, timescale, duration.
const timed = (type: string, timescale: number, duration: number, rest: number) => fullBox(type, u32(0), u32(0), u32(timescale), u32(duration), zeros(rest));

// tkhd version 0 is 84 bytes of payload after version/flags: ... matrix (36) then width and height (16.16).
const tkhd = (width: number, height: number, quarterTurns = 0) => {
  const cos = [1, 0, -1, 0][quarterTurns % 4];
  const sin = [0, 1, 0, -1][quarterTurns % 4];
  const fixed = (value: number) => u32(Math.round(value * 65536));
  const matrix = concat(fixed(cos), fixed(sin), u32(0), fixed(-sin), fixed(cos), u32(0), u32(0), u32(0), u32(0x40000000));
  return fullBox('tkhd', zeros(36), matrix, fixed(width), fixed(height));
};

const track = (handler: 'vide' | 'soun', codec: string, seconds: number, samples: number, size: [number, number] = [0, 0], quarterTurns = 0) =>
  box(
    'trak',
    tkhd(size[0], size[1], quarterTurns),
    box(
      'mdia',
      timed('mdhd', 1000, seconds * 1000, 4),
      fullBox('hdlr', u32(0), ascii(handler), zeros(12)),
      box('minf', box('stbl', fullBox('stsd', u32(1), box(codec, zeros(20))), fullBox('stts', u32(1), u32(samples), u32(1000)))),
    ),
  );

export type Movie = {
  brand?: string;
  seconds: number;
  width: number;
  height: number;
  fps: number;
  videoCodec?: string;
  audioCodec?: string | null;
  quarterTurns?: number;
  mdatBytes?: number;
  moovFirst?: boolean;
  largeMdat?: boolean;
};

export const movie = ({ brand = 'isom', seconds, width, height, fps, videoCodec = 'avc1', audioCodec = 'mp4a', quarterTurns = 0, mdatBytes = 5000, moovFirst = false, largeMdat = false }: Movie) => {
  const moov = box(
    'moov',
    timed('mvhd', 600, seconds * 600, 80),
    track('vide', videoCodec, seconds, Math.round(seconds * fps), [width, height], quarterTurns),
    ...(audioCodec ? [track('soun', audioCodec, seconds, Math.round(seconds * 47))] : []),
  );
  const data = new Uint8Array(mdatBytes).fill(7);
  const mdat = largeMdat ? largeBox('mdat', data) : box('mdat', data);
  const ftyp = box('ftyp', ascii(brand), u32(0), ascii(brand));
  return moovFirst ? concat(ftyp, moov, mdat) : concat(ftyp, mdat, moov);
};

// Splits bytes into chunks of `size`, the way a download arrives.
export const chunked = (bytes: Uint8Array, size: number) => {
  const chunks: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += size) chunks.push(bytes.slice(at, at + size));
  return chunks;
};
