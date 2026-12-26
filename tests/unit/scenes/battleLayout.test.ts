// Vitest: the battle field's layout (src/scenes/battleLayout.ts, docs/ui/ui-direction.md §3.8):
import { describe, expect, it } from 'vitest';
import { ALLY_CARDS, AUG_ROW, GROUND, HUD, around, formation, allyCards, cardFrame, enemyPlate, enemySlots, intentBadge } from '../../../src/scenes/battleLayout';
import type { Rect } from '../../../src/ui/layout';

/** The left edge of the enemies' side, however many they are. */
const ENEMY_LEFT = Math.min(...[1, 2, 3].flatMap(n => enemySlots(n).map(e => e.x)));
const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('ALLY_CARDS', () => {
  it('has two 2:3 feature cards on the ground with the actor closest to enemies', () => {
    expect(ALLY_CARDS).toHaveLength(5);
    for (const c of ALLY_CARDS.slice(0, 2)) {
      expect(c.h * 2).toBe(c.w * 3);
      expect(c.y + c.h).toBe(GROUND);
    }
    expect(ALLY_CARDS[0].x).toBeGreaterThan(ALLY_CARDS[1].x);
  });

  it('keeps three readable targets aligned on the rail', () => {
    for (const c of ALLY_CARDS.slice(2)) {
      expect(c.w).toBeGreaterThanOrEqual(192);
      expect(c.h).toBeGreaterThanOrEqual(160);
      expect(c.x).toBe(ALLY_CARDS[2].x);
    }
  });

  it('only replaces the promoted reserve and skips fallen actors', () => {
    const ids = ['a','b','c','d','e'];
    expect(formation(ids, ['b','d','e'])).toEqual(['b','d','c','a','e']);
    expect(formation(ids, ['e'])).toEqual(['e','b','c','d','a']);
    expect(formation(ids, [])).toEqual(ids);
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

describe('cardFrame', () => {
  it('stands on the bottom of a full card, lower than its slot, so his head rises over it', () => {
    for (const c of ALLY_CARDS.slice(0, 2)) {
      const f = cardFrame(c);
      expect([f.x, f.w, f.y + f.h]).toEqual([c.x, c.w, c.y + c.h]);
      expect(f.y).toBeGreaterThan(c.y);
    }
  });

  it('is the whole of a small card on the rail', () => {
    for (const c of ALLY_CARDS.slice(2)) expect(cardFrame(c)).toEqual(c);
  });
});

describe('allyCards', () => {
  it('stands a party of up to three in formation with two featured cards on the ground line, A1 nearest the enemies', () => {
    for (const n of [1, 2, 3]) {
      const cards = allyCards(n);
      expect(cards).toHaveLength(n);
      for (const c of cards.slice(0, 2)) {
        expect(c.h * 2).toBe(c.w * 3);
        expect(c.y + c.h).toBe(GROUND);
        expect(c.w).toBeGreaterThanOrEqual(380);
      }
      for (let i = 1; i < n; i++) expect(cards[i - 1].x).toBeGreaterThan(cards[i].x);
    }
  });

  it('keeps the featured cards apart, left of the enemies, inside the safe area and under the augment row', () => {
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

  it('uses the rail layout for four or five, and none for an empty party', () => {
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
      expect(r.x).toBeGreaterThanOrEqual(36);
      expect(r.x + r.w).toBeLessThanOrEqual(1888);
      for (let j = i + 1; j < parts.length; j++) expect(overlap(r, parts[j]), `${i} and ${j}`).toBe(false);
    });
  });
});

describe('around (the guide card\'s scrim)', () => {
  const area = { x: 0, y: 0, w: 100, h: 80 };
  /** The area of `rects`, and whether any point of the grid lies in two of them or in a hole. */
  const cover = (rects: { x: number; y: number; w: number; h: number }[], holes: { x: number; y: number; w: number; h: number }[]) => {
    const inside = (r: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
    let twice = false, inHole = false, missed = false;
    for (let x = 0.5; x < 100; x += 1) for (let y = 0.5; y < 80; y += 1) {
      const n = rects.filter(r => inside(r, x, y)).length, hole = holes.some(h => inside(h, x, y));
      if (n > 1) twice = true;
      if (n > 0 && hole) inHole = true;
      if (n === 0 && !hole) missed = true;
    }
    return { twice, inHole, missed };
  };

  it('is the whole area with no hole, and four rects round one hole in the middle', () => {
    expect(around(area, [])).toEqual([area]);
    const one = around(area, [{ x: 20, y: 20, w: 30, h: 30 }]);
    expect(one).toHaveLength(4);
    expect(cover(one, [{ x: 20, y: 20, w: 30, h: 30 }])).toEqual({ twice: false, inHole: false, missed: false });
  });

  it('covers everything but the holes, once, for holes that overlap or run off the area', () => {
    const holes = [{ x: 10, y: 10, w: 40, h: 20 }, { x: 30, y: 20, w: 30, h: 30 }, { x: 80, y: 60, w: 50, h: 50 }];
    expect(cover(around(area, holes), holes)).toEqual({ twice: false, inHole: false, missed: false });
  });
});
