// A safe screen (the title, the lobby) shows a content release the moment it is installed: while
// the screen is up, it asks ctx.content to apply a pending release whenever nothing is open on it
// (src/core/contentApply.ts saves, then reloads the page once and the game comes back to this
// screen). Never on a battle or a story.
import type * as Phaser from 'phaser';
import { getCtx } from './ctx';

/** How often a safe screen looks again (ms), so a release waits only until a popup closes. Not gameplay. */
const LOOK_MS = 500;

/**
 * Applies a pending content release while `scene` is up and `safe()` is true (the screen is ready
 * and nothing is open or leaving): when the release comes in, and every LOOK_MS after.
 * @example applyContentWhenSafe(this, () => this.ready && !this.leaving && this.list === null);
 */
export function applyContentWhenSafe(scene: Phaser.Scene, safe: () => boolean): void {
  const { content } = getCtx(scene);
  const look = (): void => {
    if (content.pending !== null && safe()) void content.apply(scene.scene.key);
  };
  const off = content.onChange(look);
  const timer = scene.time.addEvent({ delay: LOOK_MS, loop: true, callback: look });
  scene.events.once('shutdown', () => {
    off();
    timer.remove();
  });
}
