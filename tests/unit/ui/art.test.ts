// Vitest: picture keys to textures (src/ui/art.ts) — the seam where real art replaces placeholders.
import { describe, expect, it } from 'vitest';
import {
  BUST_FOCUS, DEFAULT_POSE, artFileKeys, battleArt, battleKey, bustKey, containRect, coverCrop, coverScale, shrinkInto, faceArt, portraitKey, textureResolver,
} from '../../../src/ui/art';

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

describe('shrinkInto', () => {
  it('shrinks a CG to fit inside the largest size, its shape kept', () => {
    expect(shrinkInto(2560, 1440, { w: 1920, h: 1440 })).toEqual({ w: 1920, h: 1080 });
    expect(shrinkInto(1440, 2560, { w: 1920, h: 1440 })).toEqual({ w: 810, h: 1440 }); // a tall CG: its height holds it
  });

  it('never grows a small picture, keeps 1 px a side, and leaves a picture without a size at 0', () => {
    expect(shrinkInto(64, 36, { w: 1920, h: 1440 })).toEqual({ w: 64, h: 36 });
    expect(shrinkInto(4000, 1, { w: 1920, h: 1440 })).toEqual({ w: 1920, h: 1 });
    expect(shrinkInto(0, 36, { w: 1920, h: 1440 })).toEqual({ w: 0, h: 0 });
  });
});

describe('containRect', () => {
  const inside = (r: { x: number; y: number; w: number; h: number }, v: typeof r): boolean =>
    r.x >= v.x - 1e-9 && r.y >= v.y - 1e-9 && r.x + r.w <= v.x + v.w + 1e-9 && r.y + r.h <= v.y + v.h + 1e-9;

  it('shows the whole picture, centred, as large as the view allows (ui-direction §3.11)', () => {
    expect(containRect(2560, 1440, { x: 0, y: 0, w: 1920, h: 1080 })).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    // 19.5:9 and 20:9 phones: full height, the same gap left and right.
    expect(containRect(2560, 1440, { x: -210, y: 0, w: 2340, h: 1080 })).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    expect(containRect(2560, 1440, { x: -240, y: 0, w: 2400, h: 1080 })).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    // 4:3: full width, the gap above and below.
    expect(containRect(2560, 1440, { x: 0, y: -180, w: 1920, h: 1440 })).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
  });

  it('never cuts a picture of another shape, and enlarges a small one', () => {
    const view = { x: -240, y: 0, w: 2400, h: 1080 };
    for (const [w, h] of [[832, 1216], [1216, 832], [4, 6], [3000, 500], [1024, 1024]]) {
      const r = containRect(w, h, view);
      expect(inside(r, view), `${w}x${h}`).toBe(true);
      expect(r.w / r.h).toBeCloseTo(w / h, 6);
      expect(Math.max(r.w / view.w, r.h / view.h)).toBeCloseTo(1, 10);
    }
  });

  it('gives the view itself for a picture without a size', () => {
    expect(containRect(0, 0, { x: 0, y: 0, w: 1920, h: 1080 })).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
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

describe('artFileKeys', () => {
  it('keys each picture by its file name without the extension', () => {
    const r = artFileKeys({
      '../../assets/characters/taeho_default_neutral.webp': 'data:a',
      '../../assets/characters/cutin_taeho.png': 'data:b',
    });
    expect(r.files).toEqual({ taeho_default_neutral: 'data:a', cutin_taeho: 'data:b' });
    expect(r.skipped).toEqual([]);
  });

  it('leaves out a name a script could not write (capitals, spaces, dashes), and says which', () => {
    const r = artFileKeys({ 'a/Taeho.webp': 'x', 'a/ijun bust.webp': 'y', 'a/ijun-bust.webp': 'z', 'a/ijun_bust_neutral.webp': 'w' });
    expect(r.files).toEqual({ ijun_bust_neutral: 'w' });
    expect(r.skipped).toEqual(['a/Taeho.webp', 'a/ijun bust.webp', 'a/ijun-bust.webp']);
  });

  it('gives nothing for an empty folder', () => {
    expect(artFileKeys({})).toEqual({ files: {}, skipped: [] });
  });
});

describe('coverCrop', () => {
  it('scales a portrait picture to the box width and keeps its top when focus is 0', () => {
    // A 1024x1536 standing in a 512x512 well: half size, the top 1024x1024 shows.
    expect(coverCrop(1024, 1536, { w: 512, h: 512 }, 0)).toEqual({ scale: 0.5, x: 0, y: 0, w: 1024, h: 1024 });
  });

  it('centres the crop with focus 0.5 and takes the bottom with focus 1', () => {
    expect(coverCrop(1024, 1536, { w: 512, h: 512 }, 0.5)).toEqual({ scale: 0.5, x: 0, y: 256, w: 1024, h: 1024 });
    expect(coverCrop(1024, 1536, { w: 512, h: 512 }, 1)).toEqual({ scale: 0.5, x: 0, y: 512, w: 1024, h: 1024 });
  });

  it('crops the sides of a picture wider than the box, always centred', () => {
    // A 512 square bust in a 120x90 chip: scale to the width, the middle 512x384 shows.
    expect(coverCrop(512, 512, { w: 120, h: 90 }, 0.5)).toEqual({ scale: 120 / 512, x: 0, y: 64, w: 512, h: 384 });
    // A 512 square bust in a 90-wide, 120-tall slot: scale to the height, the middle 384x512 shows.
    expect(coverCrop(512, 512, { w: 90, h: 120 }, 0)).toEqual({ scale: 120 / 512, x: 64, y: 0, w: 384, h: 512 });
  });

  it('keeps the focus inside 0..1 and treats an empty picture or box as no crop', () => {
    expect(coverCrop(1024, 1536, { w: 512, h: 512 }, 2).y).toBe(512);
    expect(coverCrop(1024, 1536, { w: 512, h: 512 }, -1).y).toBe(0);
    expect(coverCrop(0, 0, { w: 512, h: 512 }, 0)).toEqual({ scale: 1, x: 0, y: 0, w: 0, h: 0 });
    expect(coverCrop(512, 512, { w: 0, h: 0 }, 0)).toEqual({ scale: 1, x: 0, y: 0, w: 512, h: 512 });
  });
});

describe('a character\'s pictures by use (guide 02 §4)', () => {
  const resolverOf = (...keys: string[]) => textureResolver({ exists: k => keys.includes(k) });

  it('names the battle figure and the bust like the files', () => {
    expect(battleKey('ijun')).toBe('ijun_battle_neutral');
    expect(bustKey('ijun')).toBe('ijun_bust_neutral');
  });

  it('faceArt: the bust in the middle, else the standing from its top, else nothing', () => {
    expect(faceArt(resolverOf('ijun_bust_neutral', 'ijun_default_neutral'), 'ijun')).toEqual({ key: 'ijun_bust_neutral', focusY: BUST_FOCUS });
    expect(faceArt(resolverOf('taeho_default_neutral'), 'taeho')).toEqual({ key: 'taeho_default_neutral', focusY: 0 });
    expect(faceArt(resolverOf(), 'doyun')).toBeNull();
  });

  it('battleArt: the battle figure, else the standing, else nothing', () => {
    expect(battleArt(resolverOf('ijun_battle_neutral', 'ijun_default_neutral'), 'ijun')).toBe('ijun_battle_neutral');
    expect(battleArt(resolverOf('taeho_default_neutral'), 'taeho')).toBe('taeho_default_neutral');
    expect(battleArt(resolverOf(), 'doyun')).toBeNull();
  });
});
