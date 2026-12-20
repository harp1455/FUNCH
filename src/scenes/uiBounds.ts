// The world rects of everything a player reads or presses on a screen, for the checks: every
// Button (its touch target) and every visible, non-empty Text, found by walking the scene's
// display list (an overlay marked in motion — setInMotion — is left out until it rests). The checks assert these all lie inside SAFE (docs/ui/ui-direction.md §6 rule 1);
// drawn backgrounds and scrims are Graphics and are meant to bleed, so they are not listed.
import * as Phaser from 'phaser';
import { Button } from '../ui/Button';
import type { Rect } from '../ui/layout';

/** One named rect. */
export type NamedRect = { name: string; rect: Rect };

/** The data key that marks an overlay crossing the view (the turn band sliding in or out). */
const IN_MOTION = 'uiBoundsInMotion';

/**
 * Marks an overlay that crosses the whole view while it moves (the turn band sliding in from off
 * the left edge and out past the right): uiBounds leaves it out until it rests again, when its
 * rects are listed and checked like everything else.
 * @example setInMotion(band, true); // sliding; setInMotion(band, false) while it holds
 */
export function setInMotion(o: Phaser.GameObjects.GameObject, on: boolean): void {
  o.setData(IN_MOTION, on);
}

/**
 * Every Button and visible Text of the scene, in display order. A Button counts once (its
 * label is inside it); hidden containers are skipped with everything in them.
 * @example publishState(this, 'bounds', uiBounds(this));
 */
export function uiBounds(scene: Phaser.Scene): NamedRect[] {
  const out: NamedRect[] = [];
  const walk = (list: readonly Phaser.GameObjects.GameObject[]): void => {
    for (const o of list) {
      if (o.data?.get(IN_MOTION) === true) continue;
      if (o instanceof Button) {
        if (o.visible) out.push({ name: `button:${o.name || out.length}`, rect: o.bounds() });
      } else if (o instanceof Phaser.GameObjects.Container) {
        if (o.visible) walk(o.list);
      } else if (o instanceof Phaser.GameObjects.Text) {
        if (o.visible && o.alpha > 0 && o.text !== '') {
          const b = o.getBounds();
          out.push({ name: `text:${o.text.slice(0, 16)}`, rect: { x: b.x, y: b.y, w: b.width, h: b.height } });
        }
      }
    }
  };
  walk(scene.children.list);
  return out;
}
