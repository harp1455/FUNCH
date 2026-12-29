// Every scene the finished game has, plus the dev-only UiKit gallery. Only the ones in
// IMPLEMENTED_SCENES (src/startup.ts) exist yet; screens show a way into any other one as
// "준비 중" and disabled (isImplemented), so a scene a later task adds lights up by itself.

/** The key of a scene, used by `?scene=` and by `window.game.scene`. */
export type SceneKey =
  | 'Boot' | 'Title' | 'Greet' | 'Lobby' | 'Care' | 'Story' | 'Party'
  | 'Run' | 'Battle' | 'Augment' | 'Result' | 'Gallery' | 'Album' | 'Event'
  | 'UiKit';

/** All scene keys, in the order a play-through reaches them; last, the dev gallery (`?scene=UiKit`). */
export const SCENE_KEYS: readonly SceneKey[] = [
  'Boot', 'Title', 'Greet', 'Lobby', 'Care', 'Story', 'Party', 'Run', 'Battle', 'Augment', 'Result', 'Gallery', 'Album', 'Event', 'UiKit',
];

/** True when the text is a SceneKey. */
export function isSceneKey(value: string | null): value is SceneKey {
  return value !== null && (SCENE_KEYS as readonly string[]).includes(value);
}
