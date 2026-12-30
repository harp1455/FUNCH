// Small drawn marks shared by the screens (docs/ui/ui-direction.md §3.5, §3.7-3.9, §3.12): the
// ember NEW tag, the lock, the check, the progress diamond, a run medal's star, the coin, a title's medal, the locked
// card's hatching, and the run's line icons — sword (attack), shield (guard), cross (heal), crown
// (the boss node), the augment crest and the dashed targeting line.
// They are flat shapes and 1-5px strokes, placeholders for the art kit's icon sheet (§7.3, Task
// 17): when it arrives each function becomes one image, and callers stay the same.
import type * as Phaser from 'phaser';
import type { HeatLevel } from '../core/care';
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

/** How far in a star's inner corners sit, as a share of its radius (drawStar). */
const STAR_INNER = 0.45;

/**
 * A run medal's five-pointed star of radius `r` centred at (cx, cy), a point up: filled when the
 * medal is earned, outlined otherwise. Only the medals use it (critique 41: a mark means one thing;
 * the diamond stays the mark of progress steps).
 * @example drawStar(g, theme, 52, 52, 28, theme.colors.gold, true)
 */
export function drawStar(g: Phaser.GameObjects.Graphics, theme: Theme, cx: number, cy: number, r: number, color: string, filled: boolean): void {
  const pts = vecs(Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, d = i % 2 === 0 ? r : r * STAR_INNER;
    return { x: cx + d * Math.cos(a), y: cy + d * Math.sin(a) };
  }));
  if (filled) g.fillStyle(hexToInt(color)).fillPoints(pts, true);
  else g.lineStyle(theme.shape.edge, hexToInt(color)).strokePoints(pts, true, true);
}

/**
 * The currency's coin of radius `r` centred at (cx, cy): a ring with an F in it, as on the wallet.
 * @example drawCoin(g, theme, 36, 28, 14, theme.colors.flare)
 */
export function drawCoin(g: Phaser.GameObjects.Graphics, theme: Theme, cx: number, cy: number, r: number, color: string): void {
  const u = r / 14;
  g.lineStyle(Math.max(2, (theme.shape.edge + 1) * u), hexToInt(color)).strokeCircle(cx, cy, r);
  g.fillStyle(hexToInt(color)).fillRect(cx - 5 * u, cy - 8 * u, 4 * u, 16 * u).fillRect(cx - 5 * u, cy - 8 * u, 12 * u, 4 * u).fillRect(cx - 5 * u, cy - u, 9 * u, 4 * u);
}

/**
 * A title's ribbon medal drawn around (cx, cy): a ring of radius `r` just above that point and two
 * ribbon tails below it. The whole mark is about 2.9r tall and 1.7r wide. Used wherever a season
 * title shows (a reward row, the name plate's chip, the title picker).
 * @example drawMedal(g, theme, 132, 44, 14, theme.colors.gold)
 */
export function drawMedal(g: Phaser.GameObjects.Graphics, theme: Theme, cx: number, cy: number, r: number, color: string): void {
  const u = r / 14, ink = hexToInt(color);
  g.lineStyle(Math.max(2, theme.shape.chevronStroke * u), ink).strokeCircle(cx, cy - 4 * u, r);
  g.fillStyle(ink)
    .fillTriangle(cx - 12 * u, cy + 6 * u, cx - 2 * u, cy + 6 * u, cx - 10 * u, cy + 22 * u)
    .fillTriangle(cx + 12 * u, cy + 6 * u, cx + 2 * u, cy + 6 * u, cx + 10 * u, cy + 22 * u);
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
  g.fillRoundedRect(r.x, r.y, r.w, r.h, r.h / 3);
  const k = Math.max(0, Math.min(1, ratio));
  if (k > 0) g.fillStyle(hexToInt(color)).fillRoundedRect(r.x, r.y, Math.round(r.w * k), r.h, Math.min(r.w * k / 2, r.h / 3));
}

/**
 * The theme colour of each 히트 level (core/care.ts heatLevel): accent2 안정, accent 달아오름,
 * danger 과열. Every 히트 bar and state word takes it (care room, lobby, result rows, the roster's
 * 히트 tag), so the same 히트 shows the same colour on each screen.
 * @example drawBar(g, theme, r, f / max, theme.colors[HEAT_TONE[heatLevel(p, id, tuning)]])
 */
export const HEAT_TONE: Readonly<Record<HeatLevel, 'accent2' | 'accent' | 'danger'>> = { calm: 'accent2', warm: 'accent', over: 'danger' };

/** The line icons of the run screens (§7.3 placeholders: square-ended strokes, one colour). */
export type LineIcon = 'sword' | 'shield' | 'cross' | 'crown' | 'squad' | 'film' | 'book' | 'care' | 'calendar';

/**
 * A line icon `size` px square centred at (cx, cy), stroked `chevronStroke` wide in `color`:
 * sword = attack, shield = guard, cross = heal, crown = the boss (doc §3.7, §3.8); squad, film, book and
 * care = the lobby's tiles (§3.5); calendar = the season events (the lobby's 이벤트 plate).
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
    case 'squad':
      // Two broad backs behind one.
      for (const x of [-0.55, 0.55]) {
        g.strokeCircle(P(x, -0.45).x, P(x, -0.45).y, 0.2 * h);
        g.strokePoints(vecs([P(x - 0.4, 0.5), P(x - 0.36, 0), P(x + 0.36, 0), P(x + 0.4, 0.5)]), false);
      }
      g.fillCircle(P(0, -0.45).x, P(0, -0.45).y, 0.28 * h);
      g.fillPoints(vecs([P(-0.55, 0.9), P(-0.5, 0.12), P(-0.2, -0.05), P(0.2, -0.05), P(0.5, 0.12), P(0.55, 0.9)]), true);
      break;
    case 'film':
      // A strip of film: the frame, its holes and a play mark.
      g.strokePoints(vecs([P(-0.9, -0.7), P(0.9, -0.7), P(0.9, 0.7), P(-0.9, 0.7)]), true, true);
      for (const y of [-0.42, 0, 0.42]) for (const x of [-0.68, 0.68]) g.fillRect(P(x, y).x - k, P(x, y).y - k, 2 * k, 2 * k);
      g.fillPoints(vecs([P(-0.24, -0.38), P(0.38, 0), P(-0.24, 0.38)]), true);
      break;
    case 'book':
      // An open book.
      for (const s of [-1, 1]) {
        g.strokePoints(vecs([P(0, -0.45), P(0.45 * s, -0.7), P(0.95 * s, -0.55), P(0.95 * s, 0.6), P(0.45 * s, 0.45), P(0, 0.7)]), false);
        g.lineBetween(P(0.28 * s, -0.18).x, P(0.28 * s, -0.18).y, P(0.7 * s, -0.24).x, P(0.7 * s, -0.24).y);
        g.lineBetween(P(0.28 * s, 0.14).x, P(0.28 * s, 0.14).y, P(0.7 * s, 0.08).x, P(0.7 * s, 0.08).y);
      }
      g.lineBetween(P(0, -0.45).x, P(0, -0.45).y, P(0, 0.7).x, P(0, 0.7).y);
      break;
    case 'care':
      // A heart with a sticking plaster's cross in it.
      g.strokePoints(vecs([P(0, 0.85), P(-0.85, 0), P(-0.85, -0.45), P(-0.5, -0.75), P(-0.2, -0.7), P(0, -0.42), P(0.2, -0.7), P(0.5, -0.75), P(0.85, -0.45), P(0.85, 0)]), true, true);
      g.fillRect(P(-0.1, 0).x, P(0, -0.3).y, 0.2 * h, 0.72 * h);
      g.fillRect(P(-0.36, 0).x, P(0, -0.04).y, 0.72 * h, 0.2 * h);
      break;
    case 'calendar': {
      // A desk calendar: its page, the two rings over its top, the header rule and one day marked.
      const page = P(-0.85, -0.62);
      g.strokeRoundedRect(page.x, page.y, 1.7 * h, 1.52 * h, 0.2 * h);
      for (const x of [-0.42, 0.42]) g.lineBetween(P(x, -0.95).x, P(x, -0.95).y, P(x, -0.4).x, P(x, -0.4).y);
      g.lineBetween(P(-0.85, -0.16).x, P(-0.85, -0.16).y, P(0.85, -0.16).x, P(0.85, -0.16).y);
      const day = P(0.08, 0.2);
      g.fillRect(day.x, day.y, 0.46 * h, 0.38 * h);
      break;
    }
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

/**
 * The dot that says something waits behind an entry (an event to play, a reward to claim): a filled
 * circle of radius `r` in `accent`, ringed in `bg` so it reads over art and over a panel alike.
 * @example drawDot(g, theme, 1530, 22, 9) // the lobby's 이벤트 entry, top-right corner
 */
export function drawDot(g: Phaser.GameObjects.Graphics, theme: Theme, cx: number, cy: number, r: number): void {
  g.fillStyle(hexToInt(theme.colors.bg)).fillCircle(cx, cy, r + theme.shape.edge + 1);
  g.fillStyle(hexToInt(theme.colors.accent)).fillCircle(cx, cy, r);
}
