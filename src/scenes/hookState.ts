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

/** The registry key that records which scene published each summary last. */
const OWNERS_KEY = 'hookStateOwners';

/**
 * Publishes `value` (plain data) as `window.game.state[key]` until the scene shuts down.
 * Call again with a new value whenever it changes. Two scenes can be up at once (the augment pick
 * over the paused battle) and publish the same key: the key goes with the scene that published
 * it last, so a scene shutting down never takes away a summary another scene has published since.
 * @example publishState(this, 'uiKit', { buttons: 4, taps });
 */
export function publishState(scene: Phaser.Scene, key: string, value: unknown): void {
  const owners = (scene.registry.get(OWNERS_KEY) as Record<string, Phaser.Scene> | undefined) ?? {};
  scene.registry.set(HOOK_STATE_KEY, { ...readHookState(scene.registry), [key]: value });
  if (owners[key] === scene) return;
  scene.registry.set(OWNERS_KEY, { ...owners, [key]: scene });
  scene.events.once('shutdown', () => {
    const now = (scene.registry.get(OWNERS_KEY) as Record<string, Phaser.Scene> | undefined) ?? {};
    if (now[key] !== scene) return;
    const { [key]: _gone, ...rest } = readHookState(scene.registry);
    const { [key]: _owner, ...others } = now;
    scene.registry.set(HOOK_STATE_KEY, rest);
    scene.registry.set(OWNERS_KEY, others);
  });
}

/**
 * Publishes `value` as `window.game.state[key]` for the whole page, owned by no scene (what Boot
 * reports about the launch, such as a pending content release).
 * @example publishGlobalState(this.registry, 'content', { pending: '1.0.2' });
 */
export function publishGlobalState(registry: Phaser.Data.DataManager, key: string, value: unknown): void {
  registry.set(HOOK_STATE_KEY, { ...readHookState(registry), [key]: value });
}
