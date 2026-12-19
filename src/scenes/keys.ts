// Every scene the finished game has. Only the ones in IMPLEMENTED_SCENES exist yet.

/** The key of a scene, used by `?scene=` and by `window.game.scene`. */
export type SceneKey =
  | 'Boot' | 'Title' | 'Lobby' | 'Story' | 'Party'
  | 'Run' | 'Battle' | 'Augment' | 'Result' | 'Gallery';

/** All scene keys, in the order a play-through reaches them. */
export const SCENE_KEYS: readonly SceneKey[] = [
  'Boot', 'Title', 'Lobby', 'Story', 'Party', 'Run', 'Battle', 'Augment', 'Result', 'Gallery',
];

/** True when the text is a SceneKey. */
export function isSceneKey(value: string | null): value is SceneKey {
  return value !== null && (SCENE_KEYS as readonly string[]).includes(value);
}
