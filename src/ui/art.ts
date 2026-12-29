// Picture keys to textures. A script names its pictures by key (docs/handoff/03-content-pack-
// format.md §4.1, names from 02-character-art-nai.md §4): a background `bg_<place>`, a CG
// `cg_<scene>_<nn>`, a standing portrait `<char>_<pose>_<expr>` — each the file name without
// its extension. Whatever loads the pictures (the base assets, or an installed pack's files)
// adds each as a Phaser texture under that key; until then nothing resolves and the story
// screen draws placeholders. Only `import type` from Phaser: unit-tested in Node.
import { ART_NAME } from '../core/distribution';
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

/**
 * The size of a `w` x `h` picture shrunk to fit inside `max`, its shape kept; never grown, and
 * never under 1 px a side (a picture without a size stays 0 x 0).
 * @example shrinkInto(2560, 1440, { w: 1920, h: 1440 }) // { w: 1920, h: 1080 }
 */
export function shrinkInto(w: number, h: number, max: { w: number; h: number }): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 0, h: 0 };
  const scale = Math.min(1, max.w / w, max.h / h);
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/**
 * Where a `w` x `h` picture goes to be seen whole in `view`: as large as the view allows, its shape
 * kept, centred, nothing cut (a CG, ui-direction §3.11). On a screen of another shape the view shows
 * past two of its sides; a picture without a size gets the view itself.
 * @example const r = containRect(img.width, img.height, viewArea(scene)); img.setScale(r.w / img.width);
 */
export function containRect(w: number, h: number, view: Rect): Rect {
  if (w <= 0 || h <= 0) return { ...view };
  const scale = Math.min(view.w / w, view.h / h), rw = w * scale, rh = h * scale;
  return { x: view.x + (view.w - rw) / 2, y: view.y + (view.h - rh) / 2, w: rw, h: rh };
}

/**
 * Picture files (path to URL, as `import.meta.glob` gives them) to texture keys: each file's name
 * without its extension. A name a script could not write is left out and listed in `skipped`.
 * @example artFileKeys({ '../../assets/characters/ijun_bust_neutral.webp': url }) // { files: { ijun_bust_neutral: url }, skipped: [] }
 */
export function artFileKeys(paths: Record<string, string>): { files: Record<string, string>; skipped: string[] } {
  const files: Record<string, string> = {}, skipped: string[] = [];
  for (const [path, url] of Object.entries(paths)) {
    const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '');
    if (ART_NAME.test(name)) files[name] = url;
    else skipped.push(path);
  }
  return { files, skipped };
}

/** The part of a picture (texture px) that shows, and the scale it is drawn at. */
export type Crop = { scale: number; x: number; y: number; w: number; h: number };

/**
 * The crop that makes a `w` x `h` picture cover `box` exactly: scaled to the box's larger ratio, the
 * sides cropped evenly, the top and bottom by `focusY` (0 keeps the top, 0.5 the middle, 1 the bottom).
 * @example coverCrop(1024, 1536, { w: 512, h: 512 }, 0) // { scale: 0.5, x: 0, y: 0, w: 1024, h: 1024 }
 */
export function coverCrop(w: number, h: number, box: { w: number; h: number }, focusY: number): Crop {
  if (w <= 0 || h <= 0 || box.w <= 0 || box.h <= 0) return { scale: 1, x: 0, y: 0, w: Math.max(0, w), h: Math.max(0, h) };
  const scale = Math.max(box.w / w, box.h / h);
  const cw = Math.min(w, box.w / scale), ch = Math.min(h, box.h / scale);
  const f = Math.max(0, Math.min(1, focusY));
  return { scale, x: (w - cw) / 2, y: (h - ch) * f, w: cw, h: ch };
}

/** The battle picture's key (guide 02 §4.3, an ally's card on the field): `<char>_battle_neutral`. */
export function battleKey(char: string): string {
  return `${char}_battle_neutral`;
}

/** The bust's key (guide 02 §4.4): `<char>_bust_neutral`. */
export function bustKey(char: string): string {
  return `${char}_bust_neutral`;
}

/** Where a bust's crop sits (coverCrop focusY): a little above the middle, so the hair stays in. */
export const BUST_FOCUS = 0.35;

/** A picture to draw in a box, and coverCrop's focusY for it. */
export type ArtPick = { key: string; focusY: number };

/**
 * A character's face for a portrait well or a chip: the bust, else the reference standing from its
 * top (head and shoulders), else null for the placeholder.
 * @example const face = faceArt(textureResolver(this.textures), 'ijun');
 */
export function faceArt(art: ArtResolver, char: string): ArtPick | null {
  const bust = art(bustKey(char));
  if (bust) return { key: bust, focusY: BUST_FOCUS };
  const standing = art(portraitKey(char)) ?? art(battleKey(char));
  return standing ? { key: standing, focusY: 0 } : null;
}

/**
 * The picture in a character's card on the battle field: the battle picture, else the reference standing,
 * else null for the placeholder.
 */
export function battleArt(art: ArtResolver, char: string): string | null {
  return art(battleKey(char)) ?? art(portraitKey(char));
}
