// 기억 앨범's list (통합 할 일 9, spec docs/superpowers/specs/2026-12-28-cg-viewing-design.md §3):
// the CGs of every scene the save has seen to its end, in the order they were seen. A CG counts as
// seen once its scene has been played to the end (seenScenes), as the 통합 9 review recommended, so
// a CG on a branch the player did not take is in too. Pure: no Phaser.
import { sceneTitle } from './labels';
import type { ContentPack } from './types';

/** One CG of the album. */
export type AlbumEntry = {
  /** The CG's picture key (a script line's `cg`, as installed). */
  key: string;
  /** The scene it was first seen in. */
  sceneId: string;
  /** That scene's title (labels.ts sceneTitle). */
  title: string;
  /** Its place among that scene's CGs in the album, from 1, and how many the scene has there. */
  nth: number;
  of: number;
};

/**
 * The album: for each scene in `seenScenes` (the order the save saw them), the CGs its script shows,
 * in script order, each picture once over the whole album (the first scene that shows it keeps it).
 * Left out: a scene the pack does not have or has no script for, a scene that stands in for content
 * this boot does not have (SceneDef `standIn`: its script is not the real one), a closed CG (`cg: ''`),
 * and a picture `has` does not know (not installed on this device).
 * @example albumEntries(ctx.pack, ctx.progress.seenScenes, key => ctx.storyArt.keys.includes(key))
 */
export function albumEntries(pack: ContentPack, seenScenes: readonly string[], has: (key: string) => boolean): AlbumEntry[] {
  const out: AlbumEntry[] = [];
  const taken = new Set<string>();
  for (const sceneId of seenScenes) {
    const def = pack.scenes[sceneId];
    if (!def || def.standIn !== undefined) continue;
    const lines = pack.scripts[def.script];
    if (!lines) continue;
    const keys: string[] = [];
    for (const line of lines) {
      const key = typeof line.cg === 'string' ? line.cg.trim() : '';
      if (key === '' || taken.has(key) || !has(key)) continue;
      taken.add(key);
      keys.push(key);
    }
    const title = sceneTitle(pack, sceneId);
    keys.forEach((key, i) => out.push({ key, sceneId, title, nth: i + 1, of: keys.length }));
  }
  return out;
}

/**
 * The entries of page `page` (from 0) of `size` each, the page held inside the album (an empty album
 * has the one empty page 0).
 * @example albumPage(entries, 1, 8) // entries 8..15
 */
export function albumPage<T>(entries: readonly T[], page: number, size: number): { page: number; pages: number; items: T[] } {
  const pages = Math.max(1, Math.ceil(entries.length / size));
  const at = Math.max(0, Math.min(pages - 1, Math.floor(page)));
  return { page: at, pages, items: entries.slice(at * size, at * size + size) };
}
