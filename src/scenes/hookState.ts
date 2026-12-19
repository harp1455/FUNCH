// What a scene reports to the checks: window.game.state merges in every summary published here.
// The summaries live in the game's registry (shared by all scenes), so nothing is a module-level
// singleton and a scene's summary goes away when the scene shuts down.
import type * as Phaser from 'phaser';

/** The registry key that holds the published summaries, keyed by name. */
export const HOOK_STATE_KEY = 'hookState';

/** The published summaries in a registry (empty when none). */
export function readHookState(registry: Phaser.Data.DataManager): Record<string, unknown> {
  return (registry.get(HOOK_STATE_KEY) as Record<string, unknown> | undefined) ?? {};
}

/**
 * Publishes `value` (plain data) as `window.game.state[key]` until the scene shuts down.
 * Call again with a new value whenever it changes.
 * @example publishState(this, 'uiKit', { buttons: 4, taps });
 */
export function publishState(scene: Phaser.Scene, key: string, value: unknown): void {
  const first = !(key in readHookState(scene.registry));
  scene.registry.set(HOOK_STATE_KEY, { ...readHookState(scene.registry), [key]: value });
  if (first) {
    scene.events.once('shutdown', () => {
      const { [key]: _gone, ...rest } = readHookState(scene.registry);
      scene.registry.set(HOOK_STATE_KEY, rest);
    });
  }
}
