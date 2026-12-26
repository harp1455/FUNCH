// Vitest: tools/icon/layerFile.mjs, which tells what a layer file in tools/icon/src may be (an SVG
// on a 1024 viewBox, or a 1024 x 1024 PNG or WebP). The headers are built here byte by byte, so
// the test reads no picture file (docs/handoff/10-app-icon.md §3).
import { describe, expect, it } from 'vitest';
import { LAYER_SIDE, hasAlpha, layerProblem, layerType, rasterSize } from '../../../tools/icon/layerFile.mjs';

const bytes = (...parts: (number[] | string)[]): Uint8Array =>
  Uint8Array.from(parts.flatMap(p => (typeof p === 'string' ? [...p].map(c => c.charCodeAt(0)) : p)));
const u32be = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u24 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const u16 = (n: number): number[] => [n & 255, (n >>> 8) & 255];
const pad = (n: number): number[] => new Array(n).fill(0);

/**
 * The first bytes of a PNG of w x h: signature, IHDR (width, height, bit depth, colour type 6 =
 * RGBA unless given, and its CRC), then any further chunks given as [name, data length].
 */
const png = (w: number, h: number, colour = 6, chunks: [string, number][] = []): Uint8Array =>
  bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], u32be(13), 'IHDR', u32be(w), u32be(h), [8, colour, 0, 0, 0], pad(4),
    ...chunks.flatMap(([name, len]): (number[] | string)[] => [u32be(len), name, pad(len), pad(4)]));
/** RIFF....WEBP and the first chunk's name and size. */
const riff = (chunk: string): (number[] | string)[] => ['RIFF', u32be(0), 'WEBP', chunk, pad(4)];
/** An extended WebP (lossy with alpha is written this way): flags (0x10 = alpha), then width-1 and height-1 in 24 bits. */
const webpX = (w: number, h: number, flags = 0x10): Uint8Array => bytes(...riff('VP8X'), [flags, 0, 0, 0], u24(w - 1), u24(h - 1), pad(4));
/** A lossless WebP: the 0x2f signature, then 14 bits of width-1, 14 of height-1 and the alpha-is-used bit. */
const webpL = (w: number, h: number, alpha = true): Uint8Array => {
  const bits = ((w - 1) | ((h - 1) << 14) | ((alpha ? 1 : 0) << 28)) >>> 0;
  return bytes(...riff('VP8L'), [0x2f], [bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255], pad(8));
};
/** A lossy WebP without alpha: the frame tag, the 9d 01 2a start code, then 14-bit width and height. */
const webpLossy = (w: number, h: number): Uint8Array => bytes(...riff('VP8 '), [0, 0, 0], [0x9d, 0x01, 0x2a], u16(w), u16(h), pad(4));

describe('icon layer files', () => {
  it('reads the size from each kind of header', () => {
    expect(rasterSize(png(1024, 1024))).toEqual({ kind: 'png', w: 1024, h: 1024 });
    expect(rasterSize(png(432, 300))).toEqual({ kind: 'png', w: 432, h: 300 });
    expect(rasterSize(webpX(1024, 1024))).toEqual({ kind: 'webp', w: 1024, h: 1024 });
    expect(rasterSize(webpX(640, 2000))).toEqual({ kind: 'webp', w: 640, h: 2000 });
    expect(rasterSize(webpL(1024, 1024))).toEqual({ kind: 'webp', w: 1024, h: 1024 });
    expect(rasterSize(webpL(16384, 3))).toEqual({ kind: 'webp', w: 16384, h: 3 });
    expect(rasterSize(webpLossy(1024, 1024))).toEqual({ kind: 'webp', w: 1024, h: 1024 });
  });

  it('reads nothing from other bytes', () => {
    expect(rasterSize(bytes('GIF89a', pad(30)))).toBeNull();
    expect(rasterSize(bytes(...riff('VP8L'), [0x00], pad(10)))).toBeNull();
    expect(rasterSize(bytes(...riff('ALPH'), pad(10)))).toBeNull();
    expect(rasterSize(png(1, 1).subarray(0, 20))).toBeNull();
  });

  it('tells whether a picture can hold see-through pixels', () => {
    expect(hasAlpha(png(1024, 1024, 6))).toBe(true);            // RGBA
    expect(hasAlpha(png(1024, 1024, 4))).toBe(true);            // grey + alpha
    expect(hasAlpha(png(1024, 1024, 2))).toBe(false);           // RGB
    expect(hasAlpha(png(1024, 1024, 2, [['PLTE', 3], ['tRNS', 1], ['IDAT', 2]]))).toBe(true);
    expect(hasAlpha(png(1024, 1024, 2, [['IDAT', 2], ['tRNS', 1]]))).toBe(false);   // too late to count
    expect(hasAlpha(webpX(1024, 1024, 0x10))).toBe(true);
    expect(hasAlpha(webpX(1024, 1024, 0x00))).toBe(false);
    expect(hasAlpha(webpL(1024, 1024, true))).toBe(true);
    expect(hasAlpha(webpL(1024, 1024, false))).toBe(false);
    expect(hasAlpha(webpLossy(1024, 1024))).toBe(false);        // plain lossy WebP has no alpha
    expect(hasAlpha(bytes('GIF89a', pad(30)))).toBeNull();
  });

  it('knows a layer\'s type from its extension, and refuses other files', () => {
    expect(layerType('background.svg')).toBe('image/svg+xml');
    expect(layerType('foreground.PNG')).toBe('image/png');
    expect(layerType('foreground.webp')).toBe('image/webp');
    expect(() => layerType('foreground.jpg')).toThrow(/\.svg, \.png or \.webp/);
    expect(() => layerType('foreground')).toThrow(/\.svg, \.png or \.webp/);
  });

  it('takes an SVG on the 1024 viewBox and a 1024 x 1024 picture, and says what is wrong with anything else', () => {
    expect(LAYER_SIDE).toBe(1024);
    const svg = (box: string): Uint8Array => bytes(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><rect/></svg>`);
    expect(layerProblem('layer.svg', svg('0 0 1024 1024'))).toBeNull();
    expect(layerProblem('layer.svg', svg('0 0 512 512'))).toMatch(/viewBox="0 0 1024 1024"/);
    expect(layerProblem('foreground.png', png(1024, 1024))).toBeNull();
    expect(layerProblem('foreground.webp', webpX(1024, 1024))).toBeNull();
    expect(layerProblem('foreground.webp', webpX(512, 512))).toMatch(/1024 x 1024 pixels, not 512 x 512/);
    // The extension and the bytes must agree: the page is told the type from the extension.
    expect(layerProblem('foreground.png', webpX(1024, 1024))).toMatch(/not a PNG/);
    expect(layerProblem('foreground.webp', png(1024, 1024))).toMatch(/not a WebP/);
    expect(layerProblem('foreground.gif', png(1024, 1024))).toMatch(/\.svg, \.png or \.webp/);
    // A layer drawn over another, or whose shape is its alpha, must be able to hold see-through pixels.
    expect(layerProblem('foreground.png', png(1024, 1024, 2), { alpha: true })).toMatch(/see-through/);
    expect(layerProblem('foreground.webp', webpLossy(1024, 1024), { alpha: true })).toMatch(/see-through/);
    expect(layerProblem('monochrome.webp', webpL(1024, 1024, false), { alpha: true })).toMatch(/see-through/);
    expect(layerProblem('foreground.webp', webpX(1024, 1024), { alpha: true })).toBeNull();
    expect(layerProblem('background.png', png(1024, 1024, 2))).toBeNull();
    expect(layerProblem('layer.svg', svg('0 0 1024 1024'), { alpha: true })).toBeNull();
  });
});
