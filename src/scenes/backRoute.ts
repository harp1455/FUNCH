// Where the Android back button goes (통합 할 일 10, critique 11; spec
// 2026-12-28-phone-continuity-design §6; src/platform/backButton.ts brings it, and Escape in a browser).
// On the screen on top (the last active scene, the augment pick over its battle):
//   1. the popup on top (a Modal) closes, as its 닫기 would; one without a 닫기 (the left-run card, the
//      chapter-open card, a card that waits on its own button) stays, and the back button does nothing;
//   2. else the screen answers it itself (BackHandler: the battle pauses or goes on, the story closes
//      its log or shows its hidden window, the lobby and the title ask 「게임을 끝낼까요?」);
//   3. else the screen's 뒤로 plate (a Button named 'back': 편성, 회상, 케어, 이벤트) is pressed.
// Anything else (the run hub, whose way out is the held 토벌 포기, the augment pick, the result, the
// greeting, Boot's cards) does nothing.
import type * as Phaser from 'phaser';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

/** A screen that answers the back button itself, once no popup is open over it: true when it did. */
export interface BackHandler {
  onBack(): boolean;
}

/** The screen on top: the last active scene that is not Boot, or null. */
export function topScene(game: Phaser.Game): Phaser.Scene | null {
  const active = game.scene.getScenes(true).filter((s) => s.scene.key !== 'Boot');
  return active[active.length - 1] ?? null;
}

/** The popup on top of `scene`: its last Modal that is shown and not closing, or null. */
export function topModal(scene: Phaser.Scene): Modal | null {
  const open = scene.children.list.filter((o): o is Modal => o instanceof Modal && o.visible && !o.closing);
  return open[open.length - 1] ?? null;
}

/**
 * Does what the back button does on the screen on top (see the file's head).
 * @example watchBack(() => routeBack(game));
 */
export function routeBack(game: Phaser.Game): void {
  const scene = topScene(game);
  if (!scene) return;
  const modal = topModal(scene);
  if (modal) {
    modal.closeButton?.activate();
    return;
  }
  if ((scene as Partial<BackHandler>).onBack?.()) return;
  const back = scene.children.list.find((o): o is Button => o instanceof Button && o.name === 'back');
  back?.activate();
}
