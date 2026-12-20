// Screen changes (docs/ui/ui-direction.md §3.3 sceneWipe): a `bg` slab with 12° edges sweeps
// left to right over the view, the next scene starts under it, and the slab sweeps on off the
// right edge. wipeTo() is the covering half, wipeIn() the uncovering half.
import type * as Phaser from 'phaser';
import { hexToInt } from './color';
import { vecs } from './draw';
import { viewArea } from './layout';
import { slantOffset } from './shapes';
import type { Theme } from './theme';

/** Draw order of the wipe: above popups (1000). */
const WIPE_DEPTH = 2000;

/** The slab covering the view exactly when at x offset 0, with a lean either side. */
function slab(scene: Phaser.Scene, theme: Theme): { g: Phaser.GameObjects.Graphics; travel: number } {
  const v = viewArea(scene);
  const lean = slantOffset(v.h, theme.shape.slantDeg);
  const g = scene.add.graphics().setDepth(WIPE_DEPTH);
  g.fillStyle(hexToInt(theme.colors.bg));
  g.fillPoints(vecs([
    { x: v.x - lean, y: v.y + v.h }, { x: v.x, y: v.y }, { x: v.x + v.w + lean, y: v.y }, { x: v.x + v.w, y: v.y + v.h },
  ]), true);
  return { g, travel: v.w + 2 * lean };
}

/**
 * Covers the view from the left, then starts scene `key` (with `data`) under the cover.
 * Input on the leaving scene is switched off at once, so a second tap cannot start a second wipe.
 * No `data` starts the scene with `{}`: Phaser keeps a scene's last start data when it is given
 * none, so a screen opened once with `{ runId }` would otherwise see that run again.
 * @example wipeTo(this, theme, 'Lobby');
 */
export function wipeTo(scene: Phaser.Scene, theme: Theme, key: string, data?: object): void {
  scene.input.enabled = false;
  const { g, travel } = slab(scene, theme);
  g.x = -travel;
  const m = theme.motion.sceneWipe;
  scene.tweens.add({ targets: g, x: 0, duration: m.ms, ease: m.ease, onComplete: () => scene.scene.start(key, data ?? {}) });
}

/**
 * Uncovers a newly started scene: the slab leaves over the right edge. Calls `done` at the end.
 * @example create() { …build the screen…; wipeIn(this, theme, () => this.ready = true); }
 */
export function wipeIn(scene: Phaser.Scene, theme: Theme, done?: () => void): void {
  const { g, travel } = slab(scene, theme);
  const m = theme.motion.sceneWipe;
  scene.tweens.add({ targets: g, x: travel, duration: m.ms, ease: m.ease, onComplete: () => { g.destroy(); done?.(); } });
}
