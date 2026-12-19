// Screen layout. The world is 1920x1080; the rectangle SAFE is where all UI goes. On a wider
// or taller screen (Scale.EXPAND) the game grows around it and backgrounds bleed outside.
import type * as Phaser from 'phaser';

/** The 16:9 safe area in world coordinates. Every button, label and panel stays inside it. */
export const SAFE = { x: 0, y: 0, w: 1920, h: 1080 } as const;

/** A rectangle in world coordinates. */
export interface Rect { x: number; y: number; w: number; h: number }

/**
 * The visible world rectangle when the game is `gameW` x `gameH` and SAFE is centred in it.
 * Pure, so it is unit-tested without a browser.
 */
export function computeViewArea(gameW: number, gameH: number): Rect {
  return {
    x: SAFE.x - (gameW - SAFE.w) / 2,
    y: SAFE.y - (gameH - SAFE.h) / 2,
    w: gameW,
    h: gameH,
  };
}

/** The full visible world rectangle of the scene right now, SAFE centred in it. Draw backgrounds over this. */
export function viewArea(scene: Phaser.Scene): Rect {
  return computeViewArea(scene.scale.gameSize.width, scene.scale.gameSize.height);
}

/**
 * Scrolls the scene's main camera so SAFE stays centred, now and after every resize.
 * The resize listener is removed when the scene shuts down.
 */
export function centerCamera(scene: Phaser.Scene): void {
  const apply = (): void => {
    const v = viewArea(scene);
    scene.cameras.main.setScroll(v.x, v.y);
  };
  apply();
  scene.scale.on('resize', apply);
  scene.events.once('shutdown', () => scene.scale.off('resize', apply));
}
