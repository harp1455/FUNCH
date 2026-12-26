// The world rects of everything a player reads or presses on a screen, for the checks: every
// Button (its touch target) and every visible, non-empty Text, found by walking the scene's
// display list (an overlay marked in motion — setInMotion — is left out until it rests; in a
// container marked with the band it shows in — setClip, a grid scrolling under drawn covers — each
// is cut to that band, and one wholly outside it is left out). The checks assert these all lie inside SAFE (docs/ui/ui-direction.md §6 rule 1);
// drawn backgrounds and scrims are Graphics and are meant to bleed, so they are not listed.
import * as Phaser from 'phaser';
import { Button } from '../ui/Button';
import { clipRect, meetClips, type Clip, type Rect } from '../ui/layout';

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

/** The data key that holds the world rect a container's children show in (setClip). */
const CLIP = 'uiBoundsClip';

/**
 * Marks a container whose children show only inside `clip` (world coordinates; ui/layout.ts Clip),
 * as a grid that scrolls under drawn covers does: uiBounds lists each Button and Text in it cut to
 * that band, and leaves out one wholly outside it, which no player can read or press there. Cut
 * only where something hides it: a clip without `x`/`w` cuts nothing sideways, so a text past the
 * screen edge still fails the safe-area check. Null clears it.
 * @example setClip(grid, { y: 192, h: 848 }) // shows between the header cover and the band at y 1040
 */
export function setClip(o: Phaser.GameObjects.Container, clip: Clip | null): void {
  o.setData(CLIP, clip);
}

/**
 * Every Button and visible Text of the scene, in display order. A Button counts once (its
 * label is inside it); hidden containers are skipped with everything in them; inside a container
 * marked with setClip each rect is cut to its band, and one wholly outside it is left out.
 * @example publishState(this, 'bounds', uiBounds(this));
 */
export function uiBounds(scene: Phaser.Scene): NamedRect[] {
  const out: NamedRect[] = [];
  const add = (name: string, r: Rect, clip: Clip | null): void => {
    const shown = clipRect(r, clip);
    if (shown) out.push({ name, rect: shown });
  };
  const walk = (list: readonly Phaser.GameObjects.GameObject[], clip: Clip | null): void => {
    for (const o of list) {
      if (o.data?.get(IN_MOTION) === true) continue;
      if (o instanceof Button) {
        if (o.visible) add(`button:${o.name || out.length}`, o.bounds(), clip);
      } else if (o instanceof Phaser.GameObjects.Container) {
        const own = (o.data?.get(CLIP) as Clip | null | undefined) ?? null;
        if (o.visible) walk(o.list, own ? meetClips(own, clip) : clip);
      } else if (o instanceof Phaser.GameObjects.Text) {
        if (o.visible && o.alpha > 0 && o.text !== '') {
          const b = o.getBounds();
          add(`text:${o.text.slice(0, 16)}`, { x: b.x, y: b.y, w: b.width, h: b.height }, clip);
        }
      }
    }
  };
  walk(scene.children.list, null);
  return out;
}
