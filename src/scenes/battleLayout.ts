// The battle screen's layout in world px (docs/ui/ui-direction.md §3.8). Pure data, so the rules
// between the pieces (cards never covering each other, everything clear of the HUD and inside the
// safe area) are unit-tested without Phaser.
import type { Rect } from '../ui/layout';

/** The line the allies' cards stand on; the HUD starts below it. */
export const GROUND = 748;

/** Two full figures and a rail with room for three more targets. */
export const ALLY_CARDS: readonly Rect[] = [
  { x: 648, y: 178, w: 380, h: 570 }, { x: 252, y: 178, w: 380, h: 570 },
  ...[0, 1, 2].map(i => ({ x: 36, y: 178 + i * 195, w: 200, h: 180 })),
];

/** The frame of a full card, on its slot's bottom edge: shorter than the slot, so his head and shoulders rise over it. */
export const CARD_FRAME_H = 490;

/** The frame of the card in `slot`: the whole slot on the rail, the lower CARD_FRAME_H of a full card's. */
export function cardFrame(slot: Rect): Rect {
  const h = Math.min(slot.h, CARD_FRAME_H);
  return { x: slot.x, y: slot.y + slot.h - h, w: slot.w, h };
}

/** Return independent slots, since the cast changes places at the turn boundary. */
export function allyCards(count: number): Rect[] {
  return ALLY_CARDS.slice(0, Math.max(0, count)).map(r => ({ ...r, x: count <= 2 ? r.x - 110 : r.x }));
}

/** Promote the next two living actors. Everyone else keeps their slot whenever possible. */
export function formation(previous: string[], live: string[]): string[] {
  const ids = previous.slice();
  live.slice(0, 2).forEach((id, i) => {
    const j = ids.indexOf(id);
    if (j !== -1) [ids[i], ids[j]] = [id, ids[i]];
  });
  return ids;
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
  const w = 218, h = 60;
  return { x: slot.x + (slot.w - w) / 2, y: Math.max(104, slot.y - h - 12), w, h };
}

/** The augment row's icons, under the turn-order strip. */
export const AUG_ROW = { x: 36, y: 106, icon: 48 } as const;

/** The bottom HUD: who acts, the 열기 strip and the 협공 button over the skill cells, the ultimate. */
export const HUD = {
  actor: { x: 54, y: 854, w: 240, h: 76 },
  heat: { x: 54, y: 930, w: 240, h: 90 },
  rally: { x: 674, y: 761, w: 668, h: 88 },
  skills: { x: 316, y: 866, w: 1352, h: 188 },
  cells: 4,
  ult: { x: 1684, y: 854, w: 202, h: 210 },
} as const;

/**
 * What of `area` lies outside every hole, as rects that do not overlap (the guide card's scrim is
 * drawn as these, so the places it points at stay lit: no mask, which costs a render pass on a
 * phone). Holes are clipped to the area; overlapping holes are fine. Rows are cut at every hole
 * edge and each row's uncovered runs merged, so a few holes give a few dozen rects at most.
 * @example around({ x: 0, y: 0, w: 1920, h: 1080 }, [HUD.rally]) // four rects round the 협공 button
 */
export function around(area: Rect, holes: readonly Rect[]): Rect[] {
  const x1 = area.x + area.w, y1 = area.y + area.h;
  const cut = holes
    .map(h => ({ x: Math.max(area.x, h.x), y: Math.max(area.y, h.y), r: Math.min(x1, h.x + h.w), b: Math.min(y1, h.y + h.h) }))
    .filter(h => h.r > h.x && h.b > h.y);
  const ys = [...new Set([area.y, y1, ...cut.flatMap(h => [h.y, h.b])])].sort((a, b) => a - b);
  const out: Rect[] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const top = ys[i], bottom = ys[i + 1];
    const blocks = cut.filter(h => h.y <= top && h.b >= bottom).sort((a, b) => a.x - b.x);
    let x = area.x;
    for (const h of blocks) {
      if (h.x > x) out.push({ x, y: top, w: h.x - x, h: bottom - top });
      x = Math.max(x, h.r);
    }
    if (x < x1) out.push({ x, y: top, w: x1 - x, h: bottom - top });
  }
  return out;
}
