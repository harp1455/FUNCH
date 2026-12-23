// The pictures of a story: which installed picture stands behind a page whose script says its place
// in words (data/backdrops.json), and which pictures a script needs. The story's pictures are
// 2560x1440 each, so they are not loaded with the rest at boot but when their story opens
// (StoryScene), and leave with it. Only types from Phaser: unit-tested in Node.
import table from '../../data/backdrops.json';
import type { ScriptLine } from '../core/types';
import type { ArtResolver } from './art';
import { isDark } from './stagePaint';

/** The rows of data/backdrops.json, their words ready to test. */
const ROWS = table.rows.map(r => ({ key: r.key, place: new RegExp(r.place), time: r.time === undefined ? null : new RegExp(r.time) }));

/** The backgrounds a place in words can get, in the table's order. */
export const BACKDROP_KEYS: readonly string[] = ROWS.map(r => r.key);

/**
 * The installed picture for a background: the picture itself when the script names one, else the one
 * data/backdrops.json has for its words. The first part of the words (between commas and full stops)
 * that names a place of the table is the place; what comes after only describes it, such as the view
 * from its window. Null when there is none, and for a dark page.
 * @example backdropArt('숙소 공용실, 밤 11시', textureResolver(this.textures)) // 'bg_penthouse_night'
 */
export function backdropArt(bg: string, art: ArtResolver): string | null {
  const own = art(bg);
  if (own !== null || isDark(bg)) return own;
  for (const part of bg.split(/[.,]/).map(p => p.trim())) {
    const rows = ROWS.filter(r => r.place.test(part));
    if (rows.length === 0) continue;
    for (const r of rows) {
      const key = r.time === null || r.time.test(bg) ? art(r.key) : null;
      if (key !== null) return key;
    }
    return null;
  }
  return null;
}

/** True for a picture only a story shows (a CG, or a background of the table): it is loaded when its story opens. */
export function isStoryPicture(key: string): boolean {
  return key.startsWith('cg_') || BACKDROP_KEYS.includes(key);
}

/**
 * The backgrounds and CGs the lines of a script show, each once, as `art` resolves them.
 * @example storyPictures(pack.scripts.ch1_intro, key => (key in ctx.storyArt ? key : null))
 */
export function storyPictures(lines: readonly ScriptLine[], art: ArtResolver): string[] {
  const keys = new Set<string>();
  for (const { bg, cg } of lines) {
    const found = [bg ? backdropArt(bg, art) : null, cg ? art(cg) : null];
    for (const key of found) if (key !== null) keys.add(key);
  }
  return [...keys];
}
