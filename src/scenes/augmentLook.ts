// How augments look on every run screen (docs/ui/ui-direction.md §3.7-3.9; spec 2026-12-22-battle-
// break §4, §9): the rarity's colour, the picture of the body part it grows (the loaded `aug_<id>`,
// else ui/bodyPaint.ts), a small card with that picture and the name, and the sets — a row per body
// region with its count, the steps it has switched on lit in gold and the ones to come dim.
import type * as Phaser from 'phaser';
import type { SetView } from '../core/perks';
import type { AugmentDef } from '../core/types';
import { bake, drawCover, pictureOf, BAKE } from '../ui/bake';
import { bodyShot, paintBody } from '../ui/bodyPaint';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { drawDiamond } from '../ui/marks';
import { insetPolygon, tagPoints } from '../ui/shapes';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** The colour of an augment's rarity (§3.9): common `panelEdge`, rare `gold`, epic `accent`. */
export function rarityColor(theme: Theme, rarity: AugmentDef['rarity']): string {
  return rarity === 'epic' ? theme.colors.accent : rarity === 'rare' ? theme.colors.gold : theme.colors.panelEdge;
}

/** The rarity as the screens name it. */
export const RARITY_NAMES: Record<AugmentDef['rarity'], string> = { common: '일반', rare: '희귀', epic: '영웅' };

/** The picture of augment `a`, `w` x `h` world px, as a texture (show it at scale 1 / BAKE). */
export function augmentPicture(scene: Phaser.Scene, theme: Theme, a: Pick<AugmentDef, 'id' | 'tags'>, w: number, h: number): string {
  const pic = pictureOf(scene, `aug_${a.id}`);
  return bake(scene, `augment-${pic ? 'art' : 'body'}-${a.id}-${w}x${h}`, w, h, c => {
    if (pic) drawCover(c, pic, { x: 0, y: 0, w, h }, 0.4);
    else paintBody(c, theme, w, h, bodyShot(a.id, a.tags));
  });
}

/** An augment the run holds, as a small card at `r`: its picture on a rarity-coloured edge, its name under it. */
export function addAugmentCard(scene: Phaser.Scene, theme: Theme, a: AugmentDef, r: Rect): Phaser.GameObjects.Container {
  const t = theme, col = t.colors, sp = t.space, e = t.shape.edge, picH = Math.round((r.w - 2 * e) * 0.465);
  const box = scene.add.container(r.x, r.y), g = scene.add.graphics(), outer = tagPoints(r.w, r.h, t.shape.tagCut), hue = rarityColor(t, a.rarity);
  g.fillStyle(hexToInt(hue)).fillPoints(vecs(outer), true).fillStyle(hexToInt(mix(col.panel, hue, 0.1))).fillPoints(vecs(insetPolygon(outer, e)), true);
  const pic = scene.add.image(e, e, augmentPicture(scene, t, a, r.w - 2 * e, picH)).setOrigin(0).setScale(1 / BAKE);
  // The picture's corner is cut with the card's.
  const cut = scene.add.graphics().fillStyle(hexToInt(hue)).fillPoints(vecs([{ x: 0, y: 0 }, { x: t.shape.tagCut + e, y: 0 }, { x: 0, y: t.shape.tagCut + e }]), true)
    .fillStyle(hexToInt(hue)).fillRect(0, e + picH, r.w, 3);
  const name = addText(scene, t, 'caption', '', col.text, { align: 'center' }).setOrigin(0.5).setPosition(r.w / 2, (e + picH + 3 + r.h) / 2);
  fitText(name, a.name, { w: r.w - 2 * sp[2], h: r.h - picH - 6 });
  box.add([g, pic, cut, name]);
  return box;
}

/** One set row's height for its steps (addSetRows). */
const SET_HEAD = 38, SET_LINE = 30;

/** A set's row: its name and a line per step; only the name for a set the run holds nothing of. */
const setRowH = (v: SetView): number => SET_HEAD + (v.have > 0 ? v.steps.length * SET_LINE : 0);

/** The height addSetRows needs for `views`. */
export function setRowsHeight(theme: Theme, views: readonly SetView[]): number {
  return views.reduce((h, v) => h + setRowH(v) + theme.space[4], -theme.space[4]);
}

/**
 * The sets of a run in `r` (the parent's own coordinates), a row each: the region's name, a diamond
 * per augment its last step asks for (lit for each one held), and each step's words, gold once on
 * (a set the run holds nothing of is its name alone).
 * Rows that do not fit are left out. Returns the drawn objects for the parent to hold.
 * @example panel.add(addSetRows(this, theme, setViews(rs.augments, pack), c))
 */
export function addSetRows(scene: Phaser.Scene, theme: Theme, views: readonly SetView[], r: Rect): Phaser.GameObjects.GameObject[] {
  const t = theme, col = t.colors, sp = t.space, g = scene.add.graphics(), out: Phaser.GameObjects.GameObject[] = [g];
  let y = r.y;
  for (const v of views) {
    const h = setRowH(v);
    if (y + h > r.y + r.h) break;
    const any = v.steps.some(s => s.on), top = v.steps[v.steps.length - 1]?.at ?? 0;
    g.fillStyle(hexToInt(any ? col.gold : col.panelEdge)).fillRect(r.x, y + 2, 4, h - 6);
    out.push(addText(scene, t, 'labelSmall', v.name, any ? col.text : col.textDim).setOrigin(0, 0.5).setPosition(r.x + sp[4], y + SET_HEAD / 2 - 2));
    for (let i = 0; i < top; i++) drawDiamond(g, t, r.x + r.w - 10 - (top - 1 - i) * 26, y + SET_HEAD / 2 - 2, 9, i < v.have ? col.gold : col.panelEdge, i < v.have);
    if (v.have > 0) v.steps.forEach((s, i) => {
      const ly = y + SET_HEAD + i * SET_LINE + SET_LINE / 2 - 2;
      out.push(addText(scene, t, 'numberSmall', String(s.at), s.on ? col.gold : col.textDim).setOrigin(0.5).setPosition(r.x + sp[4] + 9, ly));
      const words = addText(scene, t, 'caption', '', s.on ? col.gold : col.textDim).setOrigin(0, 0.5).setPosition(r.x + sp[4] + 30, ly);
      fitText(words, s.text, { w: r.w - sp[4] - 30, h: SET_LINE + 4 }, 0.8);
      out.push(words);
    });
    y += h + sp[4];
  }
  return out;
}
