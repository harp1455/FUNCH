// Small drawn marks shared by the lobby and the gallery (docs/ui/ui-direction.md §3.5, §3.12):
// the ember NEW tag, the lock, the check, the progress diamond and the locked card's hatching.
// They are flat shapes and 1-5px strokes, placeholders for the art kit's icon sheet (§7.3, Task
// 17): when it arrives each function becomes one image, and callers stay the same.
import type * as Phaser from 'phaser';
import { hexToInt } from './color';
import { vecs } from './draw';
import type { Rect } from './layout';
import { diagonalSegments, slantOffset } from './shapes';
import { addText } from './text';
import type { Theme } from './theme';

/**
 * The NEW tag: an ember tag whose right edge leans 12°, "NEW" in the number font in `bg`.
 * Returned as a container at (x, y), its top-left; the caller adds it where it belongs.
 * @example const tag = addNewTag(this, theme, { x: 1748, y: 380, w: 88, h: 34 }); // a tile's corner (§3.5)
 */
export function addNewTag(scene: Phaser.Scene, theme: Theme, r: Rect): Phaser.GameObjects.Container {
  const g = scene.add.graphics();
  const lean = slantOffset(r.h, theme.shape.slantDeg);
  g.fillStyle(hexToInt(theme.colors.accent));
  g.fillPoints(vecs([{ x: 0, y: 0 }, { x: r.w, y: 0 }, { x: r.w - lean, y: r.h }, { x: 0, y: r.h }]), true);
  const label = addText(scene, theme, 'numberSmall', 'NEW', theme.colors.bg).setOrigin(0.5).setPosition((r.w - lean) / 2, r.h / 2);
  return scene.add.container(r.x, r.y, [g, label]);
}

/**
 * A padlock `size` wide with its top-left at (x, y): a body and a shackle above it.
 * The whole mark is `size` x `size` tall.
 * @example drawLock(g, theme, 1800, 258, 40, theme.colors.textDim)
 */
export function drawLock(g: Phaser.GameObjects.Graphics, theme: Theme, x: number, y: number, size: number, color: string): void {
  const bodyH = size * 0.6, bodyY = y + size - bodyH;
  const r = size * 0.3, stroke = theme.shape.chevronStroke;
  g.fillStyle(hexToInt(color));
  g.fillRect(x, bodyY, size, bodyH);
  g.lineStyle(stroke, hexToInt(color));
  g.beginPath();
  g.moveTo(x + size / 2 - r, bodyY);
  g.lineTo(x + size / 2 - r, y + r + stroke / 2);
  g.arc(x + size / 2, y + r + stroke / 2, r, Math.PI, 0, false);
  g.lineTo(x + size / 2 + r, bodyY);
  g.strokePath();
  // The keyhole, cut back in the panel colour.
  g.fillStyle(hexToInt(theme.colors.panel));
  g.fillRect(x + size / 2 - stroke / 2, bodyY + bodyH * 0.3, stroke, bodyH * 0.4);
}

/**
 * A check mark `w` wide, its box's top-left at (x, y): a short and a long stroke.
 * @example drawCheck(g, theme, 1786, 776, 34, theme.colors.gold)
 */
export function drawCheck(g: Phaser.GameObjects.Graphics, theme: Theme, x: number, y: number, w: number, color: string): void {
  const h = w * 0.7;
  g.lineStyle(theme.shape.chevronStroke + 1, hexToInt(color));
  g.strokePoints(vecs([{ x, y: y + h * 0.5 }, { x: x + w * 0.36, y: y + h }, { x: x + w, y }]), false);
}

/**
 * A progress diamond of radius `r` centred at (cx, cy): filled when done, outlined otherwise.
 * @example drawDiamond(g, theme, cx, cy, 8, theme.colors.gold, true)
 */
export function drawDiamond(g: Phaser.GameObjects.Graphics, theme: Theme, cx: number, cy: number, r: number, color: string, filled: boolean): void {
  const pts = vecs([{ x: cx, y: cy - r }, { x: cx + r, y: cy }, { x: cx, y: cy + r }, { x: cx - r, y: cy }]);
  if (filled) g.fillStyle(hexToInt(color)).fillPoints(pts, true);
  else g.lineStyle(theme.shape.edge, hexToInt(color)).strokePoints(pts, true, true);
}

/**
 * Faint diagonal hatching over a rect (the locked gallery card, §3.12), every `pitch` px.
 * @example drawHatch(g, theme, { x: 0, y: 0, w: 408, h: 230 }, theme.space[3])
 */
export function drawHatch(g: Phaser.GameObjects.Graphics, theme: Theme, r: Rect, pitch: number): void {
  g.lineStyle(theme.shape.edge, hexToInt(theme.colors.text), theme.shape.frameLineAlpha / 6);
  for (const s of diagonalSegments(r.w, r.h, pitch)) g.lineBetween(r.x + s.a.x, r.y + s.a.y, r.x + s.b.x, r.y + s.b.y);
}

/**
 * A thin progress bar: the track in `text` at low alpha, the fill in `color` for `ratio` (0..1).
 * @example drawBar(g, theme, { x: 196, y: 958, w: 260, h: 8 }, 0.5, theme.colors.gold)
 */
export function drawBar(g: Phaser.GameObjects.Graphics, theme: Theme, r: Rect, ratio: number, color: string): void {
  g.fillStyle(hexToInt(theme.colors.text), theme.shape.frameLineAlpha / 2);
  g.fillRect(r.x, r.y, r.w, r.h);
  const k = Math.max(0, Math.min(1, ratio));
  if (k > 0) g.fillStyle(hexToInt(color)).fillRect(r.x, r.y, Math.round(r.w * k), r.h);
}
