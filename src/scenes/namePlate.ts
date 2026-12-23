// The player's name plate (docs/ui/ui-direction.md §3.5 top band; spec 2026-12-23 D7): a dark band
// with "FUNCH", the player's name and his honorific (config meta.playerTitle, the one the scripts
// call him by), and, when he shows a season title (core/titles.ts shownTitle), a rounded chip right
// of it with the title's medal and the title in gold. The lobby shows it in its top band; the title
// picker shows it as the preview of what a choice looks like, so both are drawn here.
import type * as Phaser from 'phaser';
import { hexToInt } from '../ui/color';
import type { Rect } from '../ui/layout';
import { drawMedal } from '../ui/marks';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** The plate's size (world px). */
export const NAME_PLATE = { w: 400, h: 64 } as const;
/**
 * The title chip: its height, gap from the plate, inner padding, the medal's ring radius and the
 * room it takes, and its widest (a title of EVENT_TITLE_MAX characters fits).
 */
const CHIP = { h: 44, gap: 10, pad: 16, medal: 9, medalW: 22, maxW: 420 } as const;
/** How strongly the chip's gold edge and the gold wash over its dark face show. */
const CHIP_EDGE_ALPHA = 0.6;
const CHIP_WASH_ALPHA = 0.1;
/** The name shown when the player has none yet. */
const NO_NAME = '이름 없음';

/** What a name plate shows. */
export type NamePlateInfo = {
  /** The player's name ('' shows NO_NAME). */
  name: string;
  /** His honorific (ctx.playerTitle), right-aligned on the plate. */
  honor: string;
  /** The season title he shows, or null for no chip. */
  title: string | null;
};

/** A drawn name plate. */
export type NamePlate = {
  /** Holds every part; its top-left is the plate's. */
  box: Phaser.GameObjects.Container;
  /** The plate and the chip together, in the box's coordinates: what a tap on the plate takes. */
  size: { w: number; h: number };
  /** The chip, in the box's coordinates, or null when no title shows. */
  chip: Rect | null;
  /** The title as the chip writes it (cut to fit), or null. */
  chipText: string | null;
};

/**
 * Draws a name plate with its top-left at (x, y): the plate NAME_PLATE big and, when `info.title`
 * is set, the title chip right of it, centred on the plate's band.
 * @example const plate = addNamePlate(this, theme, 72, 16, { name: p.playerName, honor: ctx.playerTitle, title: shownTitle(p) });
 */
export function addNamePlate(scene: Phaser.Scene, t: Theme, x: number, y: number, info: NamePlateInfo): NamePlate {
  const col = t.colors, sp = t.space, r = NAME_PLATE;
  const box = scene.add.container(x, y);
  const band = scene.add.graphics()
    .fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillRect(0, 0, r.w, r.h)
    .fillStyle(hexToInt(col.panelEdge)).fillRect(0, r.h - t.shape.edge, r.w, t.shape.edge);
  const cy = (r.h - t.shape.edge) / 2;
  const brand = addText(scene, t, 'cue', 'FUNCH', col.paper).setOrigin(0, 0.5).setPosition(sp[4], cy);
  const honor = addText(scene, t, 'caption', info.honor, col.textDim).setOrigin(1, 0.5).setPosition(r.w - sp[4], cy);
  const nx = brand.x + brand.width + sp[3];
  const name = addText(scene, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(nx, cy);
  fitText(name, info.name || NO_NAME, { w: honor.x - honor.width - sp[4] - nx, h: r.h - sp[2] });
  box.add([band, brand, name, honor]);
  if (info.title === null) return { box, size: { w: r.w, h: r.h }, chip: null, chipText: null };

  // The chip: the medal, then the title in gold, on a rounded dark face with a gold edge.
  const cx = r.w + CHIP.gap, top = cy - CHIP.h / 2, tx = CHIP.pad + CHIP.medalW + sp[3];
  const label = addText(scene, t, 'labelSmall', '', col.gold).setOrigin(0, 0.5).setPosition(cx + tx, cy);
  fitText(label, info.title, { w: CHIP.maxW - tx - CHIP.pad, h: CHIP.h - sp[2] }, 1);
  const w = Math.ceil(tx + label.displayWidth + CHIP.pad);
  const face = scene.add.graphics()
    .fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillRoundedRect(cx, top, w, CHIP.h, t.radius)
    .fillStyle(hexToInt(col.gold), CHIP_WASH_ALPHA).fillRoundedRect(cx, top, w, CHIP.h, t.radius)
    .lineStyle(t.shape.edge, hexToInt(col.gold), CHIP_EDGE_ALPHA).strokeRoundedRect(cx, top, w, CHIP.h, t.radius);
  drawMedal(face, t, cx + CHIP.pad + CHIP.medalW / 2, cy, CHIP.medal, col.gold);
  box.add([face, label]);
  return { box, size: { w: cx + w, h: r.h }, chip: { x: cx, y: top, w, h: CHIP.h }, chipText: label.text };
}
