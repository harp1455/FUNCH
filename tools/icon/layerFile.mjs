// What a layer file in tools/icon/src may be, read without a browser so that the build
// (tools/icon/build.mjs) and the unit test of the committed pictures
// (tests/unit/platform/androidRes.test.ts) check it the same way.
//
// A layer is 1024 x 1024: an SVG drawn on viewBox="0 0 1024 1024", or a PNG or WebP picture of
// exactly 1024 x 1024 pixels (a drawn character, which an SVG cannot hold; see
// docs/handoff/10-app-icon.md §3). The foreground and monochrome layers must be able to hold
// see-through pixels (outputs.mjs ALPHA_LAYERS).

/** The side of every layer, in SVG units or pixels. */
export const LAYER_SIDE = 1024;

/** The picture types a layer may be, by file extension, and the type a page reads it as. */
const TYPES = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp' };

/**
 * The media type of a layer file, from its extension; throws for any other kind of file.
 * @example layerType('foreground.webp') // 'image/webp'
 */
export function layerType(file) {
  const ext = /\.(\w+)$/.exec(file)?.[1]?.toLowerCase();
  const type = ext && TYPES[ext];
  if (!type) throw new Error(`${file}: a layer is an .svg, .png or .webp file`);
  return type;
}

/**
 * What a PNG or WebP file says it is, from its header (PNG IHDR; WebP VP8X, VP8L or VP8): its
 * kind, width and height. Null when the bytes are neither.
 * @param {Uint8Array} bytes the whole file, or at least its first 30 bytes
 * @example rasterSize(readFileSync('foreground.webp')) // { kind: 'webp', w: 1024, h: 1024 }
 */
export function rasterSize(bytes) {
  const b = bytes;
  const ascii = (at, n) => String.fromCharCode(...b.subarray(at, at + n));
  const u24 = at => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
  const u16 = at => b[at] | (b[at + 1] << 8);
  const u32be = at => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === 'PNG' && ascii(12, 4) === 'IHDR') {
    return { kind: 'png', w: u32be(16), h: u32be(20) };
  }
  if (b.length < 30 || ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WEBP') return null;
  const chunk = ascii(12, 4);
  // Extended: canvas width and height minus one, 24 bits each.
  if (chunk === 'VP8X') return { kind: 'webp', w: u24(24) + 1, h: u24(27) + 1 };
  // Lossless: after the 0x2f signature, 14 bits of width minus one, then 14 of height minus one.
  if (chunk === 'VP8L' && b[20] === 0x2f) {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return { kind: 'webp', w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
  }
  // Lossy without alpha: after the 9d 01 2a start code, 14 bits each (two scale bits above).
  if (chunk === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return { kind: 'webp', w: u16(26) & 0x3fff, h: u16(28) & 0x3fff };
  }
  return null;
}

/**
 * Whether a PNG or WebP file can have see-through pixels, from its header: a PNG with an alpha
 * colour type (4 or 6) or a tRNS chunk before its image data; a WebP whose VP8X header sets the
 * alpha flag, or a lossless one whose header says alpha is used. A plain lossy WebP ('VP8 ') has
 * none. Null when the bytes are neither format. It says what the file can hold, not whether any
 * pixel is actually see-through.
 * @param {Uint8Array} bytes the whole file
 * @example hasAlpha(readFileSync('tools/icon/src/foreground.webp')) // true
 */
export function hasAlpha(bytes) {
  const b = bytes, size = rasterSize(b);
  if (!size) return null;
  const ascii = (at, n) => String.fromCharCode(...b.subarray(at, at + n));
  if (size.kind === 'png') {
    if (b[25] === 4 || b[25] === 6) return true;
    // Chunks: 4-byte length, 4-byte name, data, 4-byte CRC. tRNS comes before the first IDAT.
    for (let at = 8; at + 8 <= b.length;) {
      const len = ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3], name = ascii(at + 4, 4);
      if (name === 'tRNS') return true;
      if (name === 'IDAT' || name === 'IEND') return false;
      at += 12 + len;
    }
    return false;
  }
  const chunk = ascii(12, 4);
  if (chunk === 'VP8X') return (b[20] & 0x10) !== 0;
  if (chunk === 'VP8L') return ((b[24] >>> 4) & 1) === 1;   // bit 28 of the 32 header bits after 0x2f
  return false;
}

/**
 * Why `bytes` (the file `file`) cannot be a layer, or null when it can: an SVG drawn on
 * viewBox="0 0 1024 1024", or a 1024 x 1024 PNG or WebP. With `alpha`, a picture must also be able
 * to hold see-through pixels (a layer drawn over another, or one whose shape is its alpha); an SVG
 * is see-through wherever it draws nothing.
 * @param {string} file the file's name (its extension says what it must be)
 * @param {Uint8Array} bytes the whole file
 * @param {{ alpha?: boolean }} [need]
 * @example layerProblem('background.svg', readFileSync('tools/icon/src/background.svg')) // null
 */
export function layerProblem(file, bytes, need = {}) {
  let type;
  try { type = layerType(file); } catch (e) { return e.message; }
  if (type === TYPES.svg) {
    const svg = new TextDecoder().decode(bytes);
    return new RegExp(`<svg[^>]*viewBox="0 0 ${LAYER_SIDE} ${LAYER_SIDE}"`).test(svg)
      ? null : `${file}: an SVG layer is drawn on viewBox="0 0 ${LAYER_SIDE} ${LAYER_SIDE}"`;
  }
  const size = rasterSize(bytes), kind = type === TYPES.png ? 'png' : 'webp';
  if (size?.kind !== kind) return `${file}: not a ${kind === 'png' ? 'PNG' : 'WebP'} picture this tool can read`;
  if (size.w !== LAYER_SIDE || size.h !== LAYER_SIDE) return `${file}: a picture layer is ${LAYER_SIDE} x ${LAYER_SIDE} pixels, not ${size.w} x ${size.h}`;
  if (need.alpha && !hasAlpha(bytes)) return `${file}: this layer needs a see-through background (save it with alpha)`;
  return null;
}
