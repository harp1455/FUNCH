// Vitest: the battle screen's presentation math (src/scenes/battleRhythm.ts) — what changed in a
// view, and how the turn-order strip's chips move when the queue advances (P1/P2 of the battle
// feel findings). Pure: no Phaser.
import { describe, expect, it } from 'vitest';
import { orderMoves, sameView } from '../../../src/scenes/battleRhythm';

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
