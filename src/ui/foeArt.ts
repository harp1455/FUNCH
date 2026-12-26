// Where an enemy's picture comes from (pure: no Phaser, so the rules are unit-tested): the loaded
// picture `enemy_<id>`, a cell of the bundled sheet `city_foes`, or the drawing of ui/foePaint.ts.
// An enemy with no picture of its own stands as another's, drawn bigger in a boss's slot, though a
// loaded picture never grows past the top of its slot (artScale), where the intent badge stands.

/** The bundled sheet's four cells, in sheet order. */
export const SHEET_CELLS = ['dumbbell', 'treadmill', 'smith', 'heat_lump'] as const;

/** Enemies that stand as another's picture until they have their own: 거대 염 덩어리 is the 염 덩어리, bigger. */
export const STAND_INS: Readonly<Record<string, string>> = { heat_giant: 'heat_lump' };

/** A slot taller than this is a boss's (the battle's lone foe), not a preview's or a wave's. */
const BOSS_SLOT_H = 400;

/**
 * Enemy `id`'s picture: `kind` where it comes from, `id` whose picture it is (its own or its
 * stand-in's), `grow` how much bigger than fitted it stands.
 */
export type FoeSource = { kind: 'art' | 'sheet' | 'drawn'; id: string; grow: number };

/**
 * Where enemy `id` standing in a slot `slotH` tall takes its picture from. First its own loaded
 * `enemy_<id>`; then, for a stand-in (STAND_INS), the other's loaded picture; then the other's or
 * its own sheet cell; else its drawing. A stand-in's picture grows `giant` times in a boss's slot.
 * `has(key)` says whether a texture is loaded.
 * @example foeSource('heat_giant', 560, (k) => k === 'enemy_heat_lump', 1.3) // { kind: 'art', id: 'heat_lump', grow: 1.3 }
 */
export function foeSource(id: string, slotH: number, has: (key: string) => boolean, giant: number): FoeSource {
  if (has(`enemy_${id}`)) return { kind: 'art', id, grow: 1 };
  const other = Object.hasOwn(STAND_INS, id) ? STAND_INS[id] : undefined;
  const grow = other !== undefined && slotH > BOSS_SLOT_H ? giant : 1;
  if (other !== undefined && has(`enemy_${other}`)) return { kind: 'art', id: other, grow };
  const cell = other ?? id;
  if ((SHEET_CELLS as readonly string[]).includes(cell)) return { kind: 'sheet', id: cell, grow };
  return { kind: 'drawn', id, grow: 1 };
}

/**
 * The scale of a loaded picture `pic` (its size in px) standing in `slot` with its feet on the
 * slot's bottom edge: fitted inside the slot, then `grow` times bigger (foeSource), but never
 * taller than the slot, so its top stays under the intent badge over the slot (a boss's badge sits
 * just above it). A picture fitted by its height cannot grow at all; a wide one fitted by its width
 * grows until it is as tall as the slot.
 * @example artScale({ w: 1000, h: 1000 }, { w: 620, h: 488 }, 1.3) // 0.488: fitted, not grown
 */
export function artScale(pic: { w: number; h: number }, slot: { w: number; h: number }, grow: number): number {
  const fitted = Math.min(slot.w / pic.w, slot.h / pic.h);
  return Math.min(fitted * grow, slot.h / pic.h);
}
