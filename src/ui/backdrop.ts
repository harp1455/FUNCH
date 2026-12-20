// Screen backdrops and art placeholders. A backdrop fills the whole visible view (it bleeds past
// SAFE on wide or tall screens, §6 rule 2) with the night colour and faint 12° rules, plus
// whatever the screen paints over it (art slots), and is repainted on every resize. Until the
// character art arrives (Task 17 guides), an art slot shows a flat bust silhouette — a shape that
// reads as "a man stands here" without pretending to be the art.
import type * as Phaser from 'phaser';
import { hexToInt } from './color';
import { vecs } from './draw';
import { viewArea, type Rect } from './layout';
import { HAIRLINE } from './shapes';
import type { Theme } from './theme';

/**
 * Adds a full-view backdrop at depth -1 and keeps it covering the view. `paint` draws the
 * screen's own art slots on the same Graphics after the base, with the current view rect.
 * @example addBackdrop(this, theme, (g, v) => drawBust(g, standing, mix(theme.colors.bg, theme.colors.panelEdge, 0.3)));
 */
export function addBackdrop(
  scene: Phaser.Scene, theme: Theme, paint?: (g: Phaser.GameObjects.Graphics, view: Rect) => void,
): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics().setDepth(-1);
  const draw = (): void => {
    const v = viewArea(scene), sh = theme.shape;
    g.clear();
    g.fillStyle(hexToInt(theme.colors.bg)).fillRect(v.x, v.y, v.w, v.h);
    const lean = v.h * Math.tan((sh.slantDeg * Math.PI) / 180);
    g.lineStyle(HAIRLINE, hexToInt(theme.colors.panelEdge), sh.frameLineAlpha / 2);
    for (let x = v.x - lean; x < v.x + v.w + lean; x += theme.space[11]) g.lineBetween(x + lean, v.y, x, v.y + v.h);
    paint?.(g, v);
  };
  draw();
  scene.scale.on('resize', draw);
  scene.events.once('shutdown', () => scene.scale.off('resize', draw));
  return g;
}

/**
 * A broad-shouldered bust silhouette filling `r` (head in the upper third, shoulders at about
 * half height, the torso running off the bottom edge). Proportions are fractions of `r`.
 * @example drawBust(g, { x: 120, y: 40, w: 980, h: 1040 }, '#2B241D')
 */
export function drawBust(g: Phaser.GameObjects.Graphics, r: Rect, color: string): void {
  const X = (f: number): number => r.x + f * r.w, Y = (f: number): number => r.y + f * r.h;
  g.fillStyle(hexToInt(color));
  // Torso and shoulders: wide traps sloping into the deltoids, the chest running off the bottom.
  g.fillPoints(vecs([
    { x: X(0.1), y: Y(1) }, { x: X(0.13), y: Y(0.62) }, { x: X(0.22), y: Y(0.5) }, { x: X(0.4), y: Y(0.43) },
    { x: X(0.6), y: Y(0.43) }, { x: X(0.78), y: Y(0.5) }, { x: X(0.87), y: Y(0.62) }, { x: X(0.9), y: Y(1) },
  ]), true);
  // Neck, then the head as an ellipse.
  g.fillRect(X(0.43), Y(0.3), r.w * 0.14, r.h * 0.15);
  g.fillEllipse(X(0.5), Y(0.22), r.w * 0.22, r.h * 0.25);
}
