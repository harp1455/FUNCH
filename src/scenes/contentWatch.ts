// What a safe screen (the title, the lobby) does the moment it comes in, while the screen is up
// and nothing is open on it:
// - a content release the repeated check found (src/core/contentApply.ts `due`): a small one is
//   fetched quietly, a large one opens the content popup first (src/scenes/contentPopup.ts), and a
//   fetched one opens it to ask 지금 적용 / 다음에 켤 때. The screen itself never changes without
//   the player's answer;
// - a newer app (APK) build the repeated checks found (src/core/updateWatch.ts): the update popup
//   opens, once per build; a content question goes first;
// - a season event that opened (the lobby only, spec D10): its notice, once per event on a device,
//   after the content question and the app update and never while the content note is up or while
//   the opening story is still due (the first-run flow).
// Never on a battle, a run or a story.
import type * as Phaser from 'phaser';
import type { UpdateOffer } from '../core/appUpdate';
import type { ContentApply } from '../core/contentApply';
import { eventToAnnounce } from '../core/eventNotice';
import { openingDue } from '../core/story';
import type { EventDef } from '../core/types';
import { contentNoteShowing } from '../platform/contentNote';
import { loadSeenEvents, type SeenEvents } from '../platform/eventsSeen';
import { getCtx, type GameCtx } from './ctx';

/** How often a safe screen looks again (ms), so a release waits only until a popup closes. Not gameplay. */
const LOOK_MS = 500;

/** Whether a content question is waiting for a safe screen (the other popups then wait their turn). */
function contentAsking(content: ContentApply): boolean {
  return content.due === 'offer' || content.due === 'ready';
}

/**
 * Deals with content releases while `scene` is up and `safe()` is true (the screen is ready and
 * nothing is open or leaving): when the state changes, and every LOOK_MS after. A small release is
 * fetched without a word (the fetch goes on after the screen is left); for a large one and for a
 * fetched one `open` is called, which opens the content popup (the screen is then no longer safe).
 * @example watchContentWhenSafe(this, () => this.ready && !this.leaving && this.modal === null, () => this.openContent());
 */
export function watchContentWhenSafe(scene: Phaser.Scene, safe: () => boolean, open: () => void): void {
  const { content } = getCtx(scene);
  const look = (): void => {
    if (!safe()) return;
    if (content.due === 'fetch') void content.download();
    else if (contentAsking(content)) open();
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
 * Not while a content question is waiting. Nothing on the web (no updater).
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
    if (!up.offers.waiting || contentAsking(content) || !safe()) return;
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

/** The registry key the announced events are kept under for the game (read from the store once a launch). */
const SEEN_EVENTS_KEY = 'eventsSeen';

/** The announced events (platform/eventsSeen.ts), read from the store the first time a launch asks. */
function seenEvents(scene: Phaser.Scene): Promise<SeenEvents> {
  const had = scene.registry.get(SEEN_EVENTS_KEY) as Promise<SeenEvents> | undefined;
  if (had) return had;
  const loading = loadSeenEvents(getCtx(scene).store, (...args: unknown[]) => console.warn(...args));
  scene.registry.set(SEEN_EVENTS_KEY, loading);
  return loading;
}

/**
 * Announces a season event that opened while `scene` is up and `safe()` is true: every LOOK_MS,
 * the open event closing first that this device has not announced yet (core/eventNotice.ts
 * eventToAnnounce at ctx.clock.now()) is marked announced and `open` is called with it. Waits
 * while a content question or an app update is waiting, while the content note is up and while the
 * opening story is still due.
 * @example announceEventWhenSafe(this, () => this.ready && this.notice === null, ev => this.openNotice(ev));
 */
export function announceEventWhenSafe(scene: Phaser.Scene, safe: () => boolean, open: (ev: EventDef) => void): void {
  let seen: SeenEvents | null = null;
  let live = true;
  void seenEvents(scene).then((s) => { if (live) seen = s; });
  const look = (): void => {
    const ctx = getCtx(scene);
    if (seen === null || !safe() || contentAsking(ctx.content) || ctx.appUpdate?.offers.waiting) return;
    if (contentNoteShowing() || openingDue(ctx.progress, ctx.tuning.openingScene)) return;
    const ev = eventToAnnounce(ctx.pack, ctx.clock.now(), seen.ids());
    if (!ev) return;
    seen.add(ev.id);
    open(ev);
  };
  const timer = scene.time.addEvent({ delay: LOOK_MS, loop: true, callback: look });
  scene.events.once('shutdown', () => {
    live = false;
    timer.remove();
  });
}
