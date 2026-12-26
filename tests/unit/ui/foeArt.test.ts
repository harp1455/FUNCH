// Vitest: where an enemy's picture comes from (ui/foeArt.ts), above all 거대 염 덩어리, who stands as
// the 염 덩어리's picture until he has his own (spec 2026-12-26-chapter-advance §3).
import { describe, expect, it } from 'vitest';
import { foeSource, SHEET_CELLS, STAND_INS } from '../../../src/ui/foeArt';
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
