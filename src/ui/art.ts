// Picture keys to textures. A script names its pictures by key (docs/handoff/03-content-pack-
// format.md §4.1, names from 02-character-art-nai.md §4): a background `bg_<place>`, a CG
// `cg_<scene>_<nn>`, a standing portrait `<char>_<pose>_<expr>` — each the file name without
// its extension. Whatever loads the pictures (the base assets, or an installed pack's files)
// adds each as a Phaser texture under that key; until then nothing resolves and the story
// screen draws placeholders. Only `import type` from Phaser: unit-tested in Node.
import type { Rect } from './layout';

/** The pose and expression a portrait entry without `pose` shows: the approved reference standing (guide 02 §4.1). */
export const DEFAULT_POSE = 'default_neutral';

/**
 * The texture key of a standing portrait: `<char>_<pose>`, the pose being `<pose>_<expr>`.
 * @example portraitKey('kai', 'default_smile') // 'kai_default_smile' (kai_default_smile.png)
 * @example portraitKey('kai') // 'kai_default_neutral'
 */
export function portraitKey(char: string, pose?: string): string {
  return `${char}_${pose ?? DEFAULT_POSE}`;
}

/** Resolves a picture key to the key of a loaded texture, or null to draw a placeholder. */
export type ArtResolver = (key: string) => string | null;

/**
 * A resolver over a texture store: a key resolves when a texture of that name is loaded.
 * @example const art = textureResolver(this.textures);
 */
export function textureResolver(textures: { exists(key: string): boolean }): ArtResolver {
  return (key) => (key !== '' && textures.exists(key) ? key : null);
}

/**
 * The scale that makes a `w` x `h` picture drawn at world size (CG and backgrounds are 2560x1440,
 * guide 02 §4.5) still cover `view` when the view is larger than the picture; never below 1, so
 * the picture's centre 1920x1080 stays exactly on the safe area.
 * @example image.setScale(coverScale(image.width, image.height, viewArea(scene)))
 */
export function coverScale(w: number, h: number, view: Rect): number {
  if (w <= 0 || h <= 0) return 1;
  return Math.max(1, view.w / w, view.h / h);
}
