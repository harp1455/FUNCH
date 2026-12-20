// Vitest: picture keys to textures (src/ui/art.ts) — the seam where real art replaces placeholders.
import { describe, expect, it } from 'vitest';
import { DEFAULT_POSE, coverScale, portraitKey, textureResolver } from '../../../src/ui/art';

describe('portraitKey', () => {
  it('joins the character and the pose_expression like the file names', () => {
    expect(portraitKey('kai', 'default_smile')).toBe('kai_default_smile');
  });

  it('uses the reference standing when the entry has no pose', () => {
    expect(portraitKey('ren')).toBe(`ren_${DEFAULT_POSE}`);
    expect(DEFAULT_POSE).toBe('default_neutral');
  });
});

describe('textureResolver', () => {
  const loaded = new Set(['bg_village', 'kai_default_smile']);
  const resolve = textureResolver({ exists: (k) => loaded.has(k) });

  it('resolves a key that is loaded to itself', () => {
    expect(resolve('bg_village')).toBe('bg_village');
    expect(resolve('kai_default_smile')).toBe('kai_default_smile');
  });

  it('gives null for a key with no texture yet, and for an empty key', () => {
    expect(resolve('cg_dummy_1')).toBeNull();
    expect(resolve('')).toBeNull();
  });
});

describe('coverScale', () => {
  it('keeps a 2560x1440 picture at world size on every phone shape the safe area allows', () => {
    expect(coverScale(2560, 1440, { x: 0, y: 0, w: 1920, h: 1080 })).toBe(1);
    expect(coverScale(2560, 1440, { x: -240, y: 0, w: 2400, h: 1080 })).toBe(1);
    expect(coverScale(2560, 1440, { x: 0, y: -180, w: 1920, h: 1440 })).toBe(1);
  });

  it('grows the picture just enough when the view is wider or taller than it', () => {
    expect(coverScale(2560, 1440, { x: -640, y: 0, w: 3200, h: 1080 })).toBe(1.25);
    expect(coverScale(1920, 1080, { x: 0, y: -180, w: 1920, h: 1440 })).toBeCloseTo(1440 / 1080, 10);
  });

  it('treats an empty picture as scale 1', () => {
    expect(coverScale(0, 0, { x: 0, y: 0, w: 1920, h: 1080 })).toBe(1);
  });
});
