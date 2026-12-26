// Vitest: the battle screen's presentation math (src/scenes/battleRhythm.ts) — what changed in a
// view, and how the turn-order strip's chips move when the queue advances (P1/P2 of the battle
// feel findings). Pure: no Phaser.
import { describe, expect, it } from 'vitest';
import { actionBeats, countValue, cutinBeats, judgeBlock, orderMoves, ringEnds, ringFloor, sameView, shakeOffset, tapBlock } from '../../../src/scenes/battleRhythm';

describe('sameView', () => {
  it('is true for two views with the same fields', () => {
    expect(sameView({ name: '카이', hp: 30, max: 60, acting: true }, { name: '카이', hp: 30, max: 60, acting: true })).toBe(true);
  });

  it('is false when any field differs, or one side has a field the other lacks', () => {
    expect(sameView({ hp: 30, max: 60 }, { hp: 29, max: 60 })).toBe(false);
    expect(sameView({ hp: 30, max: 60 }, { hp: 30, max: 60, guard: true })).toBe(false);
  });

  it('handles null (an empty slot) on either side', () => {
    expect(sameView(null, null)).toBe(true);
    expect(sameView(null, { hp: 1 })).toBe(false);
    expect(sameView({ hp: 1 }, null)).toBe(false);
  });
});

describe('orderMoves', () => {
  it('keeps the chips of units still queued, in their new slots', () => {
    const m = orderMoves(['a0', 'e0', 'a1'], ['e0', 'a1']);
    expect(m.staying).toEqual([{ uid: 'e0', from: 1, to: 0 }, { uid: 'a1', from: 2, to: 1 }]);
    expect(m.leaving).toEqual(['a0']);
    expect(m.entering).toEqual([]);
  });

  it('brings in the units new to the queue (a new round) and lets the gone ones leave', () => {
    const m = orderMoves(['a1'], ['e0', 'a1', 'a0']);
    expect(m.leaving).toEqual([]);
    expect(m.staying).toEqual([{ uid: 'a1', from: 0, to: 1 }]);
    expect(m.entering).toEqual([{ uid: 'e0', to: 0 }, { uid: 'a0', to: 2 }]);
  });

  it('names a new head only when the first chip changes', () => {
    expect(orderMoves(['a0', 'e0'], ['e0']).newHead).toBe('e0');
    expect(orderMoves(['a0', 'e0'], ['a0', 'e0']).newHead).toBeNull();
    expect(orderMoves(['a0'], []).newHead).toBeNull();
  });
});

describe('actionBeats', () => {
  const m = { windUp: { ms: 90 }, strike: { ms: 110 }, hitStop: { ms: 70 }, settle: { ms: 220 } };

  it('lands the hit after the wind-up and the strike, and hands control back once the actor is home', () => {
    expect(actionBeats(m, 1)).toEqual({ impact: 200, hitStop: 70, release: 490 });
  });

  it('plays at the battle speed: 2x halves every beat', () => {
    expect(actionBeats(m, 2)).toEqual({ impact: 100, hitStop: 35, release: 245 });
  });
});

describe('shakeOffset', () => {
  it('starts and ends at rest', () => {
    expect(shakeOffset(0, 8, 4)).toEqual({ x: 0, y: 0 });
    expect(shakeOffset(1, 8, 4)).toEqual({ x: 0, y: 0 });
  });

  it('stays within the amplitude, on whole pixels, and fades as it goes (linear decay)', () => {
    let early = 0, late = 0;
    for (let i = 1; i < 100; i++) {
      const k = i / 100, o = shakeOffset(k, 8, 4);
      expect(Math.abs(o.x)).toBeLessThanOrEqual(8);
      expect(Math.abs(o.y)).toBeLessThanOrEqual(8);
      expect(Number.isInteger(o.x) && Number.isInteger(o.y)).toBe(true);
      if (k < 0.5) early = Math.max(early, Math.abs(o.x)); else late = Math.max(late, Math.abs(o.x));
    }
    expect(early).toBeGreaterThan(late);
  });

  it('is the same every time for the same moment (no randomness)', () => {
    expect(shakeOffset(0.3, 14, 4)).toEqual(shakeOffset(0.3, 14, 4));
  });
});

describe('countValue', () => {
  it('starts at from and ends exactly at to', () => {
    expect(countValue(120, 104, 0, 8)).toBe(120);
    expect(countValue(120, 104, 1, 8)).toBe(104);
  });

  it('moves in at most `steps` whole-number steps', () => {
    const seen = new Set<number>();
    for (let i = 0; i <= 100; i++) seen.add(countValue(100, 0, i / 100, 8));
    expect(seen.size).toBeLessThanOrEqual(9); // from, 7 steps between, to
    for (const v of seen) expect(Number.isInteger(v)).toBe(true);
  });

  it('counts up for a heal and never passes the end', () => {
    const a = countValue(10, 30, 0.5, 4);
    expect(a).toBeGreaterThanOrEqual(10);
    expect(a).toBeLessThanOrEqual(30);
    expect(countValue(10, 30, 0.99, 4)).toBeLessThanOrEqual(30);
  });

  it('shows the end at once for a change smaller than a step', () => {
    expect(countValue(5, 4, 0.5, 8)).toBe(4);
  });
});

describe('cutinBeats', () => {
  const m = { cutin: { ms: 900 }, bandIn: { ms: 280 }, panelOut: { ms: 160 } };

  it('splits the cut-in into the band coming in (bandIn), holding, and leaving (panelOut), over the whole cutin time', () => {
    expect(cutinBeats(m, 1)).toEqual({ in: 280, hold: 460, out: 160, total: 900 });
  });

  it('plays at half time at 2x', () => {
    expect(cutinBeats(m, 2)).toEqual({ in: 140, hold: 230, out: 80, total: 450 });
  });

  it('never holds for less than nothing: a short cutin shares its time between coming in and leaving', () => {
    const b = cutinBeats({ ...m, cutin: { ms: 300 } }, 1);
    expect(b).toEqual({ in: 150, hold: 0, out: 150, total: 300 });
  });
});

describe('judgeBlock', () => {
  const t = { windupMs: 1000, goodMs: 200, perfectMs: 80 };

  it('judges a tap by how far it is from the ring closing, early or late alike', () => {
    expect([920, 1000, 1080].map(at => judgeBlock(at, t))).toEqual(['perfect', 'perfect', 'perfect']);
    expect([800, 919, 1081, 1200].map(at => judgeBlock(at, t))).toEqual(['good', 'good', 'good', 'good']);
    expect([799, 1201].map(at => judgeBlock(at, t))).toEqual(['miss', 'miss']);
  });
});

describe('the 막기 setting on the ring (spec 2026-12-26-battle-teaching §3)', () => {
  const t = { windupMs: 1000, goodMs: 200, perfectMs: 80 };

  it('gives nothing to an untapped ring but with 자동, which gives good', () => {
    expect((['tap', 'easy', 'auto'] as const).map(ringFloor)).toEqual(['miss', 'miss', 'good']);
  });

  it('judges a tap as judgeBlock does, but never below the floor', () => {
    expect([400, 900, 1000].map(at => tapBlock(at, t, 'miss'))).toEqual(['miss', 'good', 'perfect']);
    expect([400, 900, 1000].map(at => tapBlock(at, t, 'good'))).toEqual(['good', 'good', 'perfect']);
  });

  it('runs an untapped ring out to its good window, or to its perfect window when good is the floor', () => {
    expect([ringEnds(t, 'miss'), ringEnds(t, 'good')]).toEqual([1200, 1080]);
  });
});
