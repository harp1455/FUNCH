// Vitest: tools/icon/layerFile.mjs, which tells what a layer file in tools/icon/src may be (an SVG
// on a 1024 viewBox, or a 1024 x 1024 PNG or WebP). The headers are built here byte by byte, so
// the test reads no picture file (docs/handoff/10-app-icon.md §3).
import { describe, expect, it } from 'vitest';
import { LAYER_SIDE, layerProblem, layerType, rasterSize } from '../../../tools/icon/layerFile.mjs';

const bytes = (...parts: (number[] | string)[]): Uint8Array =>
  Uint8Array.from(parts.flatMap(p => (typeof p === 'string' ? [...p].map(c => c.charCodeAt(0)) : p)));
const u32be = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u24 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const u16 = (n: number): number[] => [n & 255, (n >>> 8) & 255];
const pad = (n: number): number[] => new Array(n).fill(0);

/** The first bytes of a PNG of w x h: signature, IHDR length and name, width, height, the rest. */
const png = (w: number, h: number): Uint8Array =>
  bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], u32be(13), 'IHDR', u32be(w), u32be(h), [8, 6, 0, 0, 0], pad(8));
/** RIFF....WEBP and the first chunk's name and size. */
const riff = (chunk: string): (number[] | string)[] => ['RIFF', u32be(0), 'WEBP', chunk, pad(4)];
/** An extended WebP (lossy with alpha is written this way): flags, then width-1 and height-1 in 24 bits. */
const webpX = (w: number, h: number): Uint8Array => bytes(...riff('VP8X'), [0x10, 0, 0, 0], u24(w - 1), u24(h - 1), pad(4));
/** A lossless WebP: the 0x2f signature, then 14 bits of width-1 and 14 of height-1. */
const webpL = (w: number, h: number): Uint8Array => {
  const bits = (w - 1) | ((h - 1) << 14);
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
  });
});
