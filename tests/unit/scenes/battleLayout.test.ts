// Vitest: the battle field's layout (src/scenes/battleLayout.ts, docs/ui/ui-direction.md §3.8):
// allies stand as 2:3 cards, the front row on the ground line, the back row smaller and clear of
// it so every card's name shows; all of them clear of the enemies and of the augment row. Pure.
import { describe, expect, it } from 'vitest';
import { ALLY_CARDS, AUG_ROW, ENEMY_SLOTS, GROUND, allyCards } from '../../../src/scenes/battleLayout';
import type { Rect } from '../../../src/ui/layout';

const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('ALLY_CARDS', () => {
  it('has five cards, each 2:3 (width:height)', () => {
    expect(ALLY_CARDS).toHaveLength(5);
    for (const c of ALLY_CARDS) expect(c.h * 2).toBe(c.w * 3);
  });

  it('stands the front row (A1-A3) on the ground line, A1 nearest the enemies', () => {
    const front = ALLY_CARDS.slice(0, 3);
    for (const c of front) expect(c.y + c.h).toBe(GROUND);
    expect(front[0].x).toBeGreaterThan(front[1].x);
    expect(front[1].x).toBeGreaterThan(front[2].x);
  });

  it('makes the back row (A4-A5) about 0.85x the front row', () => {
    for (const c of ALLY_CARDS.slice(3)) expect(Math.abs(c.w - ALLY_CARDS[0].w * 0.85)).toBeLessThanOrEqual(1);
  });

  it('never lets two cards cover each other (the back row names stay visible)', () => {
    for (let i = 0; i < ALLY_CARDS.length; i++)
      for (let j = i + 1; j < ALLY_CARDS.length; j++) expect(overlap(ALLY_CARDS[i], ALLY_CARDS[j]), `A${i + 1} and A${j + 1}`).toBe(false);
  });

  it('keeps every card left of the enemies, under the augment row and on or above the ground', () => {
    const enemyLeft = Math.min(...ENEMY_SLOTS.map(e => e.x));
    for (const c of ALLY_CARDS) {
      expect(c.x + c.w).toBeLessThan(enemyLeft);
      expect(c.y).toBeGreaterThanOrEqual(AUG_ROW.y + AUG_ROW.icon);
      expect(c.y + c.h).toBeLessThanOrEqual(GROUND);
    }
  });
});

describe('allyCards', () => {
  const enemyLeft = Math.min(...ENEMY_SLOTS.map(e => e.x));

  it('stands a party of up to three in one row of larger cards on the ground line, A1 nearest the enemies', () => {
    for (const n of [1, 2, 3]) {
      const cards = allyCards(n);
      expect(cards).toHaveLength(n);
      for (const c of cards) {
        expect(c.h * 2).toBe(c.w * 3);
        expect(c.y + c.h).toBe(GROUND);
        expect(c.w).toBeGreaterThanOrEqual(ALLY_CARDS[0].w * 1.25);
      }
      for (let i = 1; i < n; i++) expect(cards[i - 1].x).toBeGreaterThan(cards[i].x);
    }
  });

  it('keeps the one-row cards apart, left of the enemies, inside the safe area and under the augment row', () => {
    const cards = allyCards(3);
    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) expect(overlap(cards[i], cards[j]), `A${i + 1} and A${j + 1}`).toBe(false);
      expect(cards[i].x + cards[i].w).toBeLessThan(enemyLeft);
      expect(cards[i].x).toBeGreaterThanOrEqual(AUG_ROW.x);
      expect(cards[i].y).toBeGreaterThanOrEqual(AUG_ROW.y + AUG_ROW.icon);
    }
  });

  it('uses the two-row layout for four or five, and none for an empty party', () => {
    expect(allyCards(4)).toEqual(ALLY_CARDS.slice(0, 4));
    expect(allyCards(5)).toEqual(ALLY_CARDS);
    expect(allyCards(0)).toEqual([]);
  });
});
