// Which scene the game starts in: `?scene=<SceneKey>` when that scene exists, else Title.
// Also the guard for moving between scenes while some are still unbuilt (R1).
import { params } from './hook';
import { isSceneKey, type SceneKey } from './scenes/keys';

/** Scenes that have a class registered in main.ts. Later tasks add to it (Story: Task 13; Party, Run, Battle, Augment, Result: Task 14). */
export const IMPLEMENTED_SCENES: readonly SceneKey[] = ['Boot', 'Title', 'Lobby', 'Gallery', 'UiKit'];

/**
 * True when `key` has a registered scene. Screens show a way into an unbuilt scene as
 * "준비 중" and disabled instead of starting it.
 * @example new Button(this, x, y, { label: '편성', variant: 'secondary', disabled: !isImplemented('Party'), … })
 */
export function isImplemented(key: SceneKey): boolean {
  return IMPLEMENTED_SCENES.includes(key);
}

/** The scene to start after Boot. Unknown or unbuilt keys fall back to Title. */
export function startSceneFromAddress(): SceneKey {
  const asked = params.get('scene');
  return isSceneKey(asked) && asked !== 'Boot' && isImplemented(asked) ? asked : 'Title';
}
