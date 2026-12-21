// The battle field's layout in world px (docs/ui/ui-direction.md §3.8). Pure data, so the rules
// between the pieces (cards never covering each other, everything clear of the HUD) are
// unit-tested without Phaser.
import type { Rect } from '../ui/layout';

/** The feet line: the front row of cards and the enemies stand on it; the ground is drawn below it. */
export const GROUND = 800;

/**
 * A1..A5 for a party of four or five, each ally's card (2:3, the picture inside a frame). Front
 * row A1-A3 (A1 nearest the enemies) on the ground line; back row A4-A5 at 0.85x, behind the gaps
 * between the front cards and clear of them, so every card's name shows. (A smaller party stands
 * in ALLY_CARDS_ONE_ROW; allyCards picks.)
 */
export const ALLY_CARDS: readonly Rect[] = [
  { x: 600, y: 476, w: 216, h: 324 }, { x: 364, y: 476, w: 216, h: 324 }, { x: 128, y: 476, w: 216, h: 324 },
  { x: 498, y: 184, w: 184, h: 276 }, { x: 262, y: 184, w: 184, h: 276 },
];

/**
 * A party of up to three stands in one row of larger cards (1.33x the two-row front cards), A1
 * nearest the enemies, on the ground line: with no back row there is room for them.
 */
export const ALLY_CARDS_ONE_ROW: readonly Rect[] = [
  { x: 728, y: 368, w: 288, h: 432 }, { x: 416, y: 368, w: 288, h: 432 }, { x: 104, y: 368, w: 288, h: 432 },
];

/**
 * The cards for a party of `count`, A1 first: one row of larger cards for up to three
 * (ALLY_CARDS_ONE_ROW), else the two rows (ALLY_CARDS). A party larger than five shares slots,
 * as the battle warns.
 * @example allyCards(2) // [A1, A2] of ALLY_CARDS_ONE_ROW
 */
export function allyCards(count: number): readonly Rect[] {
  if (count <= 0) return [];
  return count <= ALLY_CARDS_ONE_ROW.length ? ALLY_CARDS_ONE_ROW.slice(0, count) : ALLY_CARDS.slice(0, count);
}

/** E1..E3: E2 is the boss slot (taller, higher). */
export const ENEMY_SLOTS: readonly Rect[] = [
  { x: 1064, y: 300, w: 224, h: 420 }, { x: 1316, y: 260, w: 224, h: 460 }, { x: 1568, y: 300, w: 224, h: 420 },
];

/** The augment row's icons, under the turn-order strip. */
export const AUG_ROW = { x: 72, y: 112, icon: 48 } as const;
