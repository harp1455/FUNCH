// Small bridge between the plain points of shapes.ts and Phaser's Graphics.
import type * as Phaser from 'phaser';
import type { Pt } from './shapes';

/**
 * Points for Graphics.fillPoints / strokePoints. Their types ask for Vector2[], but they only
 * read `x` and `y` (Graphics.js), so plain points are passed through as they are.
 * @example g.fillPoints(vecs(tagPoints(280, 88, 16)), true);
 */
export function vecs(points: readonly Pt[]): Phaser.Math.Vector2[] {
  return points as unknown as Phaser.Math.Vector2[];
}
