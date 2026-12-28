// Where the Android back button goes (통합 할 일 10, critique 11; spec
// 2026-12-28-phone-continuity-design §6; src/platform/backButton.ts brings it, and Escape in a browser).
// On the screen on top (the last active scene, the augment pick over its battle):
//   1. the popup on top closes, as its 닫기 would: a Modal by its close button, or a popup that is not
//      a Modal but said how (closeOnBack: the 전체 명단 list, the learn band). A Modal without a
//      닫기 (the left-run card, the chapter-open card, a card that waits on its own button) stays,
//      and the back button does nothing;
//   2. else the screen answers it itself (BackHandler: the battle pauses or goes on, the story closes
//      its log or shows its hidden window, the lobby and the title ask 「게임을 끝낼까요?」);
//   3. else the screen's 뒤로 plate (a Button named 'back': 편성, 회상, 케어, 이벤트) is pressed, but
//      only where a tap could reach it (reachable): under a care answer's dim or a guide card it is not.
// Anything else (the run hub, whose way out is the held 토벌 포기, the augment pick, the result, the
// greeting) does nothing. While Boot alone is up (the 19+ question, the download and failure cards)
// or the game has not booted yet, the back button sends the app to the back where the game can, as
// Android 12 and later did before the game took the button (a download on Boot's card goes on).
// While a finger or a mouse button is down on the game the back button does nothing at all: a popup it
// closed, or a pause it ended, would leave that press to be let go over whatever was under it, and the
// release would land there as a tap (an augment taken, a skill used) that the player never made.
import type * as Phaser from 'phaser';
import { canExit, toBackground } from '../platform/backButton';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

/** A screen that answers the back button itself, once no popup is open over it: true when it did. */
export interface BackHandler {
  onBack(): boolean;
}

/** The popups that are not Modals, each with what closes it (closeOnBack). Gone with the object. */
const closers = new WeakMap<Phaser.GameObjects.GameObject, () => void>();

/**
 * Makes `obj`, a top-level popup that is not a Modal, one the back button closes: `close` runs as its
 * own 닫기 or tap would (it may do nothing yet, e.g. while the popup is still coming in, and the back
 * button still goes no further). Forgotten once `obj` is destroyed.
 * @example closeOnBack(box, close);
 */
export function closeOnBack(obj: Phaser.GameObjects.GameObject, close: () => void): void {
  closers.set(obj, close);
}

/** The screen on top: the last active scene that is not Boot, or null. */
export function topScene(game: Phaser.Game): Phaser.Scene | null {
  const active = game.scene.getScenes(true).filter((s) => s.scene.key !== 'Boot');
  return active[active.length - 1] ?? null;
}

/**
 * What closes the popup on top of `scene` (the last shown in drawing order that is a Modal not
 * closing, or a closeOnBack popup), or null when none is open. A Modal without a 닫기 gives a close
 * that does nothing.
 */
export function topPopup(scene: Phaser.Scene): (() => void) | null {
  scene.children.depthSort();
  const list = scene.children.list;
  for (let i = list.length - 1; i >= 0; i--) {
    const o = list[i] as Phaser.GameObjects.GameObject & { visible?: boolean };
    if (o.visible === false) continue;
    if (o instanceof Modal) {
      if (o.closing) continue;
      return () => { o.closeButton?.activate(); };
    }
    const close = closers.get(o);
    if (close) return close;
  }
  return null;
}

/**
 * True when a tap on the middle of `button` would reach it: the same hit test and drawing order
 * Phaser's input uses (the top-most interactive object under the point takes the tap), so a plate
 * under a dim, a guide card or a list that covers the screen is not reachable.
 * @example if (reachable(this, this.pauseBtn)) this.setPaused(!this.paused);
 */
export function reachable(scene: Phaser.Scene, button: Button): boolean {
  if (button.disabled || !button.visible) return false;
  const cam = scene.cameras.main, r = button.bounds();
  const at = cam.matrixCombined.transformPoint(r.x + r.w / 2, r.y + r.h / 2, { x: 0, y: 0 });
  const pointer = { x: at.x, y: at.y, camera: cam } as unknown as Phaser.Input.Pointer;
  const input = scene.input as Phaser.Input.InputPlugin & { _list: Phaser.GameObjects.GameObject[] };
  const under = input.manager.hitTest(pointer, input._list, cam, []);
  const top = input.sortGameObjects(under, pointer)[0];
  for (let o: Phaser.GameObjects.GameObject | null | undefined = top; o; o = o.parentContainer) {
    if (o === button) return true;
  }
  return false;
}

/**
 * True while any pointer (a finger, a mouse button) is down on the game. A mouse pointer counts only
 * while a button is still held as of its last event (`buttons`, which a move updates too), so a press
 * whose release never reached the page (the window lost focus) does not keep the back button off.
 */
function pressed(game: Phaser.Game): boolean {
  return game.isBooted && game.input.pointers.some((p) => p.isDown && p.buttons !== 0);
}

/**
 * Does what the back button does on the screen on top (see the file's head).
 * @example watchBack(() => routeBack(game));
 */
export function routeBack(game: Phaser.Game): void {
  if (pressed(game)) return;
  const active = game.isBooted ? game.scene.getScenes(true) : [];
  if (!game.isBooted || (active.length > 0 && active.every((s) => s.scene.key === 'Boot'))) {
    if (canExit()) toBackground();
    return;
  }
  const scene = topScene(game);
  if (!scene) return; // between two screens
  const close = topPopup(scene);
  if (close) {
    close();
    return;
  }
  if ((scene as Partial<BackHandler>).onBack?.()) return;
  const back = scene.children.list.find((o): o is Button => o instanceof Button && o.name === 'back');
  if (back && reachable(scene, back)) back.activate();
}
