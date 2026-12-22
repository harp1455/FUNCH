// The augment description popup shared by the run screens (docs/ui/ui-direction.md §3.7 "탭하면
// 설명 팝업", §3.8 "탭하면 설명", §3.9 보유 증강 보기): a row per augment — its picture on the rarity's
// colour, the name, the description and what it changes in verdigris — in one column, or two past
// ONE_COLUMN, the rows closing up so a long run's list still fits the screen; beside them the
// sets they add up to.
import type * as Phaser from 'phaser';
import { effectRows } from '../core/labels';
import { setViews } from '../core/perks';
import type { AugmentDef } from '../core/types';
import { BAKE } from '../ui/bake';
import { hexToInt } from '../ui/color';
import { SAFE, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { HAIRLINE } from '../ui/shapes';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { addSetRows, augmentPicture, rarityColor, setRowsHeight } from './augmentLook';

/** As many augments as one column lists. */
const ONE_COLUMN = 4;
/** A column's width with one and with two of them, the sets' width, and the gutter between them. */
const COL_W = { one: 780, two: 600 } as const, SETS_W = 400, GUTTER = 40;
/** A row's height at most and at least; under WORDS the description is left out. */
const ROW = { max: 148, min: 84, words: 116 } as const;
/** The tallest the popup gets. */
const MAX_H = 1000;

/**
 * Opens a popup listing `augs` (an empty list says there are none yet) with their sets. `onClose`
 * runs once it has closed.
 * @example this.modal = openAugmentInfo(this, theme, '보유 증강', owned.map(id => pack.augments[id]), () => { this.modal = null; });
 */
export function openAugmentInfo(scene: Phaser.Scene, theme: Theme, title: string, augs: readonly AugmentDef[], onClose: () => void): Modal {
  const t = theme, col = t.colors, sp = t.space;
  const cols = augs.length > ONE_COLUMN ? 2 : 1, colW = cols === 1 ? COL_W.one : COL_W.two, rows = Math.max(1, Math.ceil(augs.length / cols));
  const views = setViews(augs.map(a => a.id), { augments: Object.fromEntries(augs.map(a => [a.id, a])) });
  const head = 2 * sp[6] + Math.round(t.text.subheading.size * t.text.subheading.lineHeight) + sp[5];
  const rowH = Math.max(ROW.min, Math.min(ROW.max, Math.floor((MAX_H - head) / rows)));
  const h = head + Math.max(augs.length ? rows * rowH : 60, views.length ? setRowsHeight(t, views) : 0);
  const w = 2 * sp[6] + cols * colW + (cols - 1) * GUTTER + (views.length ? GUTTER + SETS_W : 0);
  const modal = new Modal(scene, { x: Math.round((SAFE.w - w) / 2), y: Math.round((SAFE.h - h) / 2), w, h }, { title, theme: t, onClose });
  const b = modal.contentRect();
  if (augs.length === 0) {
    modal.panel.add(addText(scene, t, 'body', '아직 얻은 증강이 없습니다', col.textDim).setPosition(b.x, b.y));
    return modal;
  }
  augs.forEach((a, i) => modal.panel.add(augmentRow(scene, t, a, { x: b.x + (i % cols) * (colW + GUTTER), y: b.y + Math.floor(i / cols) * rowH, w: colW, h: rowH })));
  if (views.length > 0) {
    const x = b.x + cols * colW + (cols - 1) * GUTTER + GUTTER;
    modal.panel.add(scene.add.graphics().fillStyle(hexToInt(col.panelEdge), 0.6).fillRect(x - GUTTER / 2, b.y, HAIRLINE, b.h));
    modal.panel.add(addSetRows(scene, t, views, { x, y: b.y, w: SETS_W, h: b.h }));
  }
  return modal;
}

/** One augment's row in `r`. */
function augmentRow(scene: Phaser.Scene, t: Theme, a: AugmentDef, r: Rect): Phaser.GameObjects.GameObject[] {
  const col = t.colors, sp = t.space, picH = r.h - sp[4], picW = Math.min(230, Math.round(picH * 2)), x = r.x + picW + sp[5], w = r.x + r.w - x, words = r.h >= ROW.words;
  const pic = scene.add.image(r.x + 4, r.y, augmentPicture(scene, t, a, picW - 4, picH)).setOrigin(0).setScale(1 / BAKE);
  const edge = scene.add.graphics().fillStyle(hexToInt(rarityColor(t, a.rarity))).fillRect(r.x, r.y, 4, picH);
  const name = addText(scene, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(x, r.y + 18);
  fitText(name, a.name, { w, h: 36 });
  const effects = addText(scene, t, 'caption', '', col.accent2).setOrigin(0, 0.5).setPosition(x, r.y + picH - 16);
  fitText(effects, effectRows(a).map(e => `${e.label} ${e.value}`).join(' · '), { w, h: 34 }, 0.7);
  const text = addText(scene, t, 'caption', '', col.textDim, { wrapWidth: w }).setOrigin(0, 0.5).setPosition(x, r.y + (18 + picH - 16) / 2);
  if (words) fitText(text, a.text, { w, h: picH - 64 }, 0.8);
  return [pic, edge, name, text, effects];
}
