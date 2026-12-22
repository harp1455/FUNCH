// The battle's own marks (spec 2026-12-22-battle-break §9): the three attack types, the elements of
// an enemy's attack, the 열기 flame. Each type has a shape as well as a colour, so it reads without
// the colour. Flat shapes, centred at (cx, cy) in a `size` box.
import type * as Phaser from 'phaser';
import type { AttackType, Element } from '../core/types';
import { hexToInt, mix } from './color';
import { vecs } from './draw';
import { insetPolygon, tagPoints, type Pt } from './shapes';
import type { Theme } from './theme';

/** An attack type's colour: 강타 ember, 연타 brass, 제압 verdigris. */
export function typeColor(theme: Theme, type: AttackType): string {
  return type === 'strike' ? theme.colors.accent : type === 'rush' ? theme.colors.gold : theme.colors.accent2;
}

/** An element's colour: 불 ember, 쇳덩이 pale iron, 발톱 danger red. */
export function elementColor(theme: Theme, el: Element): string {
  return el === 'fire' ? theme.colors.accent : el === 'claw' ? theme.colors.danger : theme.colors.textDim;
}

/**
 * An attack type's mark: 강타 a burst round a solid centre, 연타 three slashes, 제압 two hooks closing.
 * @example drawTypeMark(g, theme, 'strike', 24, 24, 36, theme.colors.bg)
 */
export function drawTypeMark(g: Phaser.GameObjects.Graphics, type: AttackType, cx: number, cy: number, size: number, color: string): void {
  const h = size / 2, P = (x: number, y: number): Pt => ({ x: cx + x * h, y: cy + y * h });
  g.fillStyle(hexToInt(color));
  if (type === 'strike') {
    // An eight-pointed impact, long and short points in turn.
    const pts = Array.from({ length: 16 }, (_, i) => {
      const r = i % 2 ? 0.42 : i % 4 === 0 ? 1 : 0.72, a = (i * Math.PI) / 8 - Math.PI / 2;
      return P(r * Math.cos(a), r * Math.sin(a));
    });
    g.fillPoints(vecs(pts), true);
  } else if (type === 'rush') {
    for (const [x, len] of [[-0.62, 0.7], [0, 1], [0.62, 0.7]] as const) {
      g.fillPoints(vecs([P(x + 0.34 * len, -0.95 * len), P(x + 0.16, 0.1), P(x - 0.34 * len, 0.95 * len), P(x - 0.16, -0.1)]), true);
    }
  } else {
    // Two thick hooks facing each other, and what they hold.
    for (const s of [1, -1]) {
      g.fillPoints(vecs([P(-0.2 * s, -0.95 * s), P(-0.95 * s, -0.55 * s), P(-0.95 * s, 0.55 * s), P(-0.2 * s, 0.95 * s), P(-0.2 * s, 0.55 * s), P(-0.58 * s, 0.32 * s), P(-0.58 * s, -0.32 * s), P(-0.2 * s, -0.55 * s)]), true);
    }
    g.fillPoints(vecs([P(0, -0.3), P(0.3, 0), P(0, 0.3), P(-0.3, 0)]), true);
  }
}

/**
 * An attack type's mark on its plate, `size` wide, centred at (x, y): in its colour when `on` (the
 * party can strike with it), an unlit outline when not.
 * @example drawTypePlate(g, theme, 'grip', 40, 40, 34, true)
 */
export function drawTypePlate(g: Phaser.GameObjects.Graphics, theme: Theme, type: AttackType, x: number, y: number, size: number, on: boolean): void {
  const col = theme.colors, pts = tagPoints(size, size, size / 5).map(p => ({ x: p.x + x - size / 2, y: p.y + y - size / 2 }));
  if (on) g.fillStyle(hexToInt(typeColor(theme, type))).fillPoints(vecs(pts), true);
  else g.fillStyle(hexToInt(col.bg), 0.7).fillPoints(vecs(pts), true).lineStyle(theme.shape.edge, hexToInt(col.panelEdge)).strokePoints(vecs(insetPolygon(pts, 1)), true, true);
  drawTypeMark(g, type, x, y, size * 0.64, on ? col.bg : mix(col.panelEdge, col.textDim, 0.35));
}

/** An element's mark: a flame, a block of iron, three claw cuts. */
export function drawElement(g: Phaser.GameObjects.Graphics, el: Element, cx: number, cy: number, size: number, color: string): void {
  const h = size / 2, P = (x: number, y: number): Pt => ({ x: cx + x * h, y: cy + y * h });
  g.fillStyle(hexToInt(color));
  if (el === 'fire') drawFlame(g, cx, cy, size, color);
  else if (el === 'metal') {
    g.fillPoints(vecs([P(-0.95, -0.5), P(-0.55, -0.5), P(-0.55, -0.16), P(0.55, -0.16), P(0.55, -0.5), P(0.95, -0.5), P(0.95, 0.5), P(0.55, 0.5), P(0.55, 0.16), P(-0.55, 0.16), P(-0.55, 0.5), P(-0.95, 0.5)]), true);
  } else for (const x of [-0.55, 0, 0.55]) g.fillPoints(vecs([P(x + 0.32, -0.9), P(x + 0.12, 0.2), P(x - 0.32, 0.9), P(x - 0.06, -0.1)]), true);
}

/** The 열기 flame: one leaning tongue. */
export function drawFlame(g: Phaser.GameObjects.Graphics, cx: number, cy: number, size: number, color: string): void {
  const h = size / 2, P = (x: number, y: number): Pt => ({ x: cx + x * h, y: cy + y * h });
  g.fillStyle(hexToInt(color));
  g.fillPoints(vecs([P(0.12, -1), P(0.3, -0.45), P(0.62, -0.2), P(0.68, 0.35), P(0.4, 0.82), P(0, 1), P(-0.42, 0.84), P(-0.68, 0.38), P(-0.56, -0.12), P(-0.28, -0.02), P(-0.14, -0.5)]), true);
}
