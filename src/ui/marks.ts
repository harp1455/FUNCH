// Small drawn marks shared by the screens (docs/ui/ui-direction.md §3.5, §3.7-3.9, §3.12): the
// ember NEW tag, the lock, the check, the progress diamond, the locked card's hatching, and the
// run's line icons — sword (attack), shield (guard), cross (heal), crown (the boss node), the
// augment crest and the dashed targeting line.
// They are flat shapes and 1-5px strokes, placeholders for the art kit's icon sheet (§7.3, Task
// 17): when it arrives each function becomes one image, and callers stay the same.
import type * as Phaser from 'phaser';
import { hexToInt } from './color';
import { vecs } from './draw';
import type { Rect } from './layout';
import { dashSegments, diagonalSegments, platePoints, slantOffset, type Pt } from './shapes';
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
 * A state tag in the NEW tag's shape with a Korean word (e.g. "과열" in `danger`), the word in
 * `labelSmall` in `bg`. Returned as a container at (x, y), its top-left.
 * @example addStateTag(this, theme, { x: 1700, y: 380, w: 88, h: 34 }, '과열', theme.colors.danger)
 */
export function addStateTag(scene: Phaser.Scene, theme: Theme, r: Rect, text: string, color: string): Phaser.GameObjects.Container {
  const g = scene.add.graphics();
  const lean = slantOffset(r.h, theme.shape.slantDeg);
  g.fillStyle(hexToInt(color));
  g.fillPoints(vecs([{ x: 0, y: 0 }, { x: r.w, y: 0 }, { x: r.w - lean, y: r.h }, { x: 0, y: r.h }]), true);
  // A short tag (a chip's strip) takes the caption size, so the word fits its height.
  const label = addText(scene, theme, r.h < 36 ? 'caption' : 'labelSmall', text, theme.colors.bg).setOrigin(0.5).setPosition((r.w - lean) / 2, r.h / 2);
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

/** The line icons of the run screens (§7.3 placeholders: square-ended strokes, one colour). */
export type LineIcon = 'sword' | 'shield' | 'cross' | 'crown';

/**
 * A line icon `size` px square centred at (cx, cy), stroked `chevronStroke` wide in `color`:
 * sword = attack, shield = guard, cross = heal, crown = the boss (doc §3.7, §3.8).
 * @example drawIcon(g, theme, 'sword', 1124, 252, 32, theme.colors.danger)
 */
export function drawIcon(g: Phaser.GameObjects.Graphics, theme: Theme, icon: LineIcon, cx: number, cy: number, size: number, color: string): void {
  const h = size / 2, k = theme.shape.chevronStroke;
  const P = (x: number, y: number): Pt => ({ x: cx + x * h, y: cy + y * h });
  g.lineStyle(k, hexToInt(color));
  g.fillStyle(hexToInt(color));
  switch (icon) {
    case 'sword': {
      // A blade on the diagonal, a cross guard, the grip and a square pommel at its end.
      const line = (a: Pt, b: Pt): void => { g.lineBetween(a.x, a.y, b.x, b.y); };
      line(P(-0.35, 0.35), P(0.85, -0.85));
      line(P(-0.65, 0.05), P(-0.05, 0.65));
      line(P(-0.35, 0.35), P(-0.7, 0.7));
      const pommel = P(-0.8, 0.8);
      g.fillRect(pommel.x - k, pommel.y - k, 2 * k, 2 * k);
      break;
    }
    case 'shield':
      g.strokePoints(vecs([P(-0.75, -0.85), P(0.75, -0.85), P(0.75, 0.05), P(0, 0.9), P(-0.75, 0.05)]), true, true);
      g.lineBetween(P(0, -0.85).x, P(0, -0.85).y, P(0, 0.9).x, P(0, 0.9).y);
      break;
    case 'cross': {
      const a = 0.28 * h;
      g.fillRect(cx - a, cy - 0.85 * h, 2 * a, 1.7 * h);
      g.fillRect(cx - 0.85 * h, cy - a, 1.7 * h, 2 * a);
      break;
    }
    case 'crown':
      g.strokePoints(vecs([P(-0.85, 0.6), P(-0.85, -0.55), P(-0.4, -0.05), P(0, -0.8), P(0.4, -0.05), P(0.85, -0.55), P(0.85, 0.6)]), true, true);
      g.lineBetween(P(-0.85, 0.3).x, P(-0.85, 0.3).y, P(0.85, 0.3).x, P(0.85, 0.3).y);
      break;
  }
}

/**
 * An augment's crest (placeholder for the art kit's augment icons, §7.3): an octagon in the
 * rarity colour with a dark face and a diamond in the middle, `size` px square, top-left (x, y).
 * @example drawCrest(g, theme, 72, 112, 48, rarityColor(theme, 'rare'))
 */
export function drawCrest(g: Phaser.GameObjects.Graphics, theme: Theme, x: number, y: number, size: number, color: string): void {
  const cut = size * 0.22, e = theme.shape.edge;
  const at = (pts: Pt[]): Pt[] => pts.map(p => ({ x: p.x + x, y: p.y + y }));
  g.fillStyle(hexToInt(color)).fillPoints(vecs(at(platePoints(size, size, cut))), true);
  g.fillStyle(hexToInt(theme.colors.bg)).fillPoints(vecs(at(platePoints(size - 2 * e, size - 2 * e, cut).map(p => ({ x: p.x + e, y: p.y + e })))), true);
  drawDiamond(g, theme, x + size / 2, y + size / 2, size * 0.24, color, true);
}

/**
 * A dashed line from `a` to `b` (§3.8 targeting line: `danger` 3px, 14 on / 8 off).
 * @example drawDashed(g, { x: 1176, y: 280 }, { x: 710, y: 380 }, 3, 14, 8, theme.colors.danger)
 */
export function drawDashed(g: Phaser.GameObjects.Graphics, a: Pt, b: Pt, width: number, dash: number, gap: number, color: string): void {
  g.lineStyle(width, hexToInt(color));
  for (const s of dashSegments(a, b, dash, gap)) g.lineBetween(s.a.x, s.a.y, s.b.x, s.b.y);
}
