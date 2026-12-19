// Which scene the game starts in: `?scene=<SceneKey>` when that scene exists, else Title.
import { params } from './hook';
import { isSceneKey, type SceneKey } from './scenes/keys';

/** Scenes that have a class registered in main.ts. Later tasks add to it. */
export const IMPLEMENTED_SCENES: readonly SceneKey[] = ['Boot', 'Title', 'UiKit'];

/** The scene to start after Boot. Unknown or unbuilt keys fall back to Title. */
export function startSceneFromAddress(): SceneKey {
  const asked = params.get('scene');
  return isSceneKey(asked) && asked !== 'Boot' && IMPLEMENTED_SCENES.includes(asked) ? asked : 'Title';
}
