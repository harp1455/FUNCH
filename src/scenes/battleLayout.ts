// The battle screen's layout in world px (docs/ui/ui-direction.md §3.8). Pure data, so the rules
// between the pieces (cards never covering each other, everything clear of the HUD and inside the
// safe area) are unit-tested without Phaser.
import type { Rect } from '../ui/layout';

/** The line the allies' cards stand on; the HUD starts below it. */
export const GROUND = 748;

/**
 * A1..A5 for a party of four or five, each ally's card (2:3, the picture inside a frame). Front
 * row A1-A3 (A1 nearest the enemies) on the ground line; back row A4-A5 smaller, behind the gaps
 * between the front cards and clear of them, so every card's name and bars show. (A smaller party
 * stands in ALLY_CARDS_ONE_ROW; allyCards picks.)
 */
export const ALLY_CARDS: readonly Rect[] = [
  { x: 640, y: 448, w: 200, h: 300 }, { x: 388, y: 448, w: 200, h: 300 }, { x: 136, y: 448, w: 200, h: 300 },
  { x: 528, y: 176, w: 172, h: 258 }, { x: 276, y: 176, w: 172, h: 258 },
];

/**
 * A party of up to three stands in one row of larger cards, A1 nearest the enemies, on the ground
 * line: with no back row there is room for them.
 */
export const ALLY_CARDS_ONE_ROW: readonly Rect[] = [
  { x: 728, y: 316, w: 288, h: 432 }, { x: 416, y: 316, w: 288, h: 432 }, { x: 104, y: 316, w: 288, h: 432 },
];

/**
 * The cards for a party of `count`, A1 first: one row of larger cards for up to three
 * (ALLY_CARDS_ONE_ROW), else the two rows (ALLY_CARDS). A party larger than five shares slots,
 * as the battle warns.
 * @example allyCards(2) // [A1, A2] of ALLY_CARDS_ONE_ROW
 */
export function allyCards(count: number): readonly Rect[] {
  if (count <= 0) return [];
  // One or two stand further from the enemies: room for the strikes and the numbers between them.
  if (count < ALLY_CARDS_ONE_ROW.length) return ALLY_CARDS_ONE_ROW.slice(0, count).map(r => ({ ...r, x: r.x - 116 }));
  return count <= ALLY_CARDS_ONE_ROW.length ? ALLY_CARDS_ONE_ROW.slice(0, count) : ALLY_CARDS.slice(0, count);
}

/** Where one, two or three enemies stand (their feet on each slot's bottom edge): one alone takes the whole side. */
const ENEMY_SLOTS: Record<number, readonly Rect[]> = {
  1: [{ x: 1140, y: 164, w: 620, h: 488 }],
  2: [{ x: 1064, y: 252, w: 384, h: 400 }, { x: 1464, y: 252, w: 384, h: 400 }],
  3: [{ x: 1060, y: 312, w: 254, h: 340 }, { x: 1330, y: 268, w: 254, h: 384 }, { x: 1600, y: 312, w: 254, h: 340 }],
};

/**
 * The slots for `count` enemies, left to right (more than three share the last three).
 * @example enemySlots(1) // the boss's
 */
export function enemySlots(count: number): readonly Rect[] {
  const slots = ENEMY_SLOTS[Math.min(3, Math.max(1, count))];
  return Array.from({ length: Math.max(0, count) }, (_, i) => slots[i % slots.length]);
}

/** An enemy's plate under its feet: its name, weaknesses, hp and 자세. */
export function enemyPlate(slot: Rect): Rect {
  const w = Math.min(slot.w - 28, 460);
  return { x: slot.x + (slot.w - w) / 2, y: 662, w, h: 94 };
}

/** An enemy's intent badge over its head. */
export function intentBadge(slot: Rect): Rect {
  const w = 196, h = 60;
  return { x: slot.x + (slot.w - w) / 2, y: Math.max(104, slot.y - h - 12), w, h };
}

/** The augment row's icons, under the turn-order strip. */
export const AUG_ROW = { x: 72, y: 112, icon: 48 } as const;

/** The bottom HUD: who acts, the 열기 strip and the 협공 button over the skill cells, the ultimate. */
export const HUD = {
  actor: { x: 72, y: 776, w: 300, h: 280 },
  heat: { x: 396, y: 776, w: 388, h: 68 },
  /** The hint line, and in its place the 전원 협공 button while it can be called. */
  rally: { x: 800, y: 772, w: 668, h: 76 },
  skills: { x: 396, y: 860, w: 1072, h: 196 },
  cells: 4,
  ult: { x: 1492, y: 776, w: 356, h: 280 },
} as const;
