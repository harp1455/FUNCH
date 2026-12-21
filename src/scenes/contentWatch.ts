// What a safe screen (the title, the lobby) shows the moment it comes in, while the screen is up
// and nothing is open on it:
// - a content release the update installed: ctx.content applies it (src/core/contentApply.ts saves,
//   then reloads the page once and the game comes back to this screen);
// - a newer app (APK) build the repeated checks found (src/core/updateWatch.ts): the update popup
//   opens, once per build; a content release waiting to be applied goes first.
// Never on a battle, a run or a story.
import type * as Phaser from 'phaser';
import type { UpdateOffer } from '../core/appUpdate';
import { getCtx, type GameCtx } from './ctx';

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

/**
 * Offers a newer app (APK) build while `scene` is up and `safe()` is true: when a check finds one,
 * and every LOOK_MS after, `open` is called once for that build (src/core/updateWatch.ts take).
 * Not while a content release waits to be applied. Nothing on the web (no updater).
 * @example offerAppUpdateWhenSafe(this, () => this.ready && !this.leaving && this.modal === null, (offer, up) => this.openUpdate(offer, up));
 */
export function offerAppUpdateWhenSafe(
  scene: Phaser.Scene,
  safe: () => boolean,
  open: (offer: UpdateOffer, up: NonNullable<GameCtx['appUpdate']>) => void,
): void {
  const { appUpdate: up, content } = getCtx(scene);
  if (!up) return;
  const look = (): void => {
    if (!up.offers.waiting || content.pending !== null || !safe()) return;
    const offer = up.offers.take();
    if (offer) open(offer, up);
  };
  const off = up.offers.onChange(look);
  const timer = scene.time.addEvent({ delay: LOOK_MS, loop: true, callback: look });
  scene.events.once('shutdown', () => {
    off();
    timer.remove();
  });
}
