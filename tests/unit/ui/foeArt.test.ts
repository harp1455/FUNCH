// Vitest: where an enemy's picture comes from (ui/foeArt.ts), above all 거대 염 덩어리, who stands as
// the 염 덩어리's picture until he has his own (spec 2026-12-26-chapter-advance §3), and how big a
// loaded picture stands: grown in a boss's slot, never taller than the slot (artScale).
import { describe, expect, it } from 'vitest';
import { artScale, foeSource, SHEET_CELLS, STAND_INS } from '../../../src/ui/foeArt';
import { loadTheme } from '../../../src/ui/theme';

const GIANT = loadTheme().shape.giantScale;
/** A boss's slot and a wave's (or a preview's). */
const BOSS_H = 560, WAVE_H = 380;
/** `has` for a game where exactly these textures are loaded. */
const loaded = (...keys: string[]) => (k: string): boolean => keys.includes(k);

describe('foeSource', () => {
  it('takes an enemy\'s own loaded picture first, at its fitted size', () => {
    expect(foeSource('kiln', BOSS_H, loaded('enemy_kiln'), GIANT)).toEqual({ kind: 'art', id: 'kiln', grow: 1 });
    expect(foeSource('heat_giant', BOSS_H, loaded('enemy_heat_giant', 'enemy_heat_lump'), GIANT)).toEqual({ kind: 'art', id: 'heat_giant', grow: 1 });
  });

  it('stands 거대 염 덩어리 as the uploaded 염 덩어리 picture, bigger only in a boss\'s slot', () => {
    expect(STAND_INS.heat_giant).toBe('heat_lump');
    expect(foeSource('heat_giant', BOSS_H, loaded('enemy_heat_lump'), GIANT)).toEqual({ kind: 'art', id: 'heat_lump', grow: GIANT });
    expect(foeSource('heat_giant', WAVE_H, loaded('enemy_heat_lump'), GIANT)).toEqual({ kind: 'art', id: 'heat_lump', grow: 1 });
    expect(GIANT).toBeGreaterThan(1);
  });

  it('falls back to the bundled sheet\'s lump cell when no lump picture is loaded either', () => {
    expect(foeSource('heat_giant', BOSS_H, loaded(), GIANT)).toEqual({ kind: 'sheet', id: 'heat_lump', grow: GIANT });
    expect(foeSource('heat_giant', WAVE_H, loaded('enemy_kiln'), GIANT)).toEqual({ kind: 'sheet', id: 'heat_lump', grow: 1 });
  });

  it('keeps the four sheet foes on their cells and every other foe on its drawing, never grown', () => {
    for (const id of SHEET_CELLS) expect(foeSource(id, BOSS_H, loaded(), GIANT), id).toEqual({ kind: 'sheet', id, grow: 1 });
    for (const id of ['kiln', 'ballpark_owner', 'mujin_rampage', 'roar_lump']) {
      expect(foeSource(id, BOSS_H, loaded('enemy_heat_lump'), GIANT), id).toEqual({ kind: 'drawn', id, grow: 1 });
    }
    // A name the stand-in table has only by inheritance is no stand-in.
    expect(foeSource('constructor', BOSS_H, loaded(), GIANT)).toEqual({ kind: 'drawn', id: 'constructor', grow: 1 });
  });
});

describe('artScale', () => {
  /** The battle's boss slot (battleLayout): 620 wide, 488 tall, the intent badge just over its top. */
  const SLOT = { w: 620, h: 488 };

  it('fits a picture inside the slot when it does not grow', () => {
    expect(artScale({ w: 1000, h: 1000 }, SLOT, 1)).toBeCloseTo(0.488);
    expect(artScale({ w: 2000, h: 1000 }, SLOT, 1)).toBeCloseTo(0.31);
  });

  it('keeps a grown square or tall picture (an uploaded 염 덩어리 as 거대 염 덩어리) no taller than the slot, under the badge', () => {
    // Arrange / Act
    const square = artScale({ w: 1000, h: 1000 }, SLOT, GIANT), tall = artScale({ w: 800, h: 1200 }, SLOT, GIANT);

    // Assert: its top stays at the slot's top or below (its feet are on the slot's bottom edge).
    expect(1000 * square).toBeLessThanOrEqual(SLOT.h + 1e-9);
    expect(1200 * tall).toBeLessThanOrEqual(SLOT.h + 1e-9);
    expect(square).toBeCloseTo(0.488);
  });

  it('grows a wide picture by `grow` while it stays inside the slot\'s height, and to that height at most', () => {
    // 4:1 fitted by its width (155 tall): 1.3 times bigger is still far under 488.
    expect(artScale({ w: 2000, h: 500 }, SLOT, GIANT)).toBeCloseTo(0.31 * GIANT);
    // 3:2 fitted by its width (413 tall): grown it would be 537, so it stops at 488.
    expect(artScale({ w: 1500, h: 1000 }, SLOT, GIANT) * 1000).toBeCloseTo(SLOT.h);
  });
});
