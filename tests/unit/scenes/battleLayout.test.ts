// Vitest: the battle field's layout (src/scenes/battleLayout.ts, docs/ui/ui-direction.md §3.8):
// allies stand as 2:3 cards, the front row on the ground line, the back row smaller and clear of
// it so every card's name shows; all of them clear of the enemies and of the augment row. Pure.
import { describe, expect, it } from 'vitest';
import { ALLY_CARDS, AUG_ROW, GROUND, HUD, allyCards, enemyPlate, enemySlots, intentBadge } from '../../../src/scenes/battleLayout';
import type { Rect } from '../../../src/ui/layout';

/** The left edge of the enemies' side, however many they are. */
const ENEMY_LEFT = Math.min(...[1, 2, 3].flatMap(n => enemySlots(n).map(e => e.x)));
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

  it('makes the back row (A4-A5) a little smaller than the front row', () => {
    for (const c of ALLY_CARDS.slice(3)) {
      expect(c.w).toBeLessThan(ALLY_CARDS[0].w);
      expect(c.w).toBeGreaterThanOrEqual(ALLY_CARDS[0].w * 0.8);
    }
  });

  it('never lets two cards cover each other (the back row names stay visible)', () => {
    for (let i = 0; i < ALLY_CARDS.length; i++)
      for (let j = i + 1; j < ALLY_CARDS.length; j++) expect(overlap(ALLY_CARDS[i], ALLY_CARDS[j]), `A${i + 1} and A${j + 1}`).toBe(false);
  });

  it('keeps every card left of the enemies, under the augment row and on or above the ground', () => {
    for (const c of ALLY_CARDS) {
      expect(c.x + c.w).toBeLessThan(ENEMY_LEFT);
      expect(c.y).toBeGreaterThanOrEqual(AUG_ROW.y + AUG_ROW.icon);
      expect(c.y + c.h).toBeLessThanOrEqual(GROUND);
    }
  });
});

describe('allyCards', () => {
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
      expect(cards[i].x + cards[i].w).toBeLessThan(ENEMY_LEFT);
      expect(cards[i].x).toBeGreaterThanOrEqual(AUG_ROW.x);
      expect(cards[i].y).toBeGreaterThanOrEqual(AUG_ROW.y + AUG_ROW.icon);
    }
  });

  it('stands one or two further from the enemies than three', () => {
    expect(allyCards(2)[0].x).toBeLessThan(allyCards(3)[0].x);
    expect(allyCards(2).every(c => c.x >= AUG_ROW.x)).toBe(true);
  });

  it('uses the two-row layout for four or five, and none for an empty party', () => {
    expect(allyCards(4)).toEqual(ALLY_CARDS.slice(0, 4));
    expect(allyCards(5)).toEqual(ALLY_CARDS);
    expect(allyCards(0)).toEqual([]);
  });
});

describe('the enemies and the HUD', () => {
  it('stands one to three enemies apart inside the safe area, each with its plate under it and its badge over it', () => {
    for (const n of [1, 2, 3]) {
      const slots = enemySlots(n), plates = slots.map(enemyPlate), badges = slots.map(intentBadge);
      expect(slots).toHaveLength(n);
      slots.forEach((s, i) => {
        expect(s.x + s.w).toBeLessThanOrEqual(1860);
        expect(plates[i].y).toBeGreaterThanOrEqual(s.y + s.h);
        expect(plates[i].y + plates[i].h).toBeLessThan(HUD.heat.y);
        expect(badges[i].y).toBeGreaterThanOrEqual(96); // under the top band
        for (let j = i + 1; j < n; j++) {
          expect(overlap(s, slots[j])).toBe(false);
          expect(overlap(plates[i], plates[j])).toBe(false);
          expect(overlap(badges[i], badges[j])).toBe(false);
        }
      });
    }
  });

  it('keeps the HUD pieces apart, under the ground line and inside the safe area', () => {
    const parts = [HUD.actor, HUD.heat, HUD.rally, HUD.skills, HUD.ult];
    parts.forEach((r, i) => {
      expect(r.y).toBeGreaterThan(GROUND);
      expect(r.y + r.h).toBeLessThanOrEqual(1080);
      expect(r.x).toBeGreaterThanOrEqual(72);
      expect(r.x + r.w).toBeLessThanOrEqual(1848);
      for (let j = i + 1; j < parts.length; j++) expect(overlap(r, parts[j]), `${i} and ${j}`).toBe(false);
    });
  });
});
