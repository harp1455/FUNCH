import { emptyPack, type UploadFile } from './distribution';
import { COLLECTIONS } from './packMerge';
import type { ContentPack } from './types';

/** A season file the author put in the upload folder: `seasons/<name>.json`. */
export const UPLOAD_SEASON = /^seasons\/[^/]+\.json$/;

/**
 * What a season file may hold: any of the pack's collections by id (COLLECTIONS: characters,
 * skills, enemies, augments, runs, scenes, chapters, scripts, events) and `upgrades` (a list, one
 * per stat). `id` and `version` may be there too (a file copied from a pack.json) and are ignored:
 * the release's come from the workflow.
 */
export const SEASON_PARTS: readonly string[] = [...COLLECTIONS, 'upgrades'];

/** Keys a season file may carry that are not merged. */
const IGNORED = new Set(['id', 'version']);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Puts the upload folder's season files into its pack: each `seasons/*.json` (in name order) is a
 * part of a pack, a whole season in one file (its events, limited characters, scenes, scripts,
 * runs, enemies...), and every entry of it is added to `pack.json` by id. Returns the upload files
 * with the season files taken out and `pack.json` written anew (an empty pack `packId`/`version`
 * when there was none); unchanged when there is no season file. What the entries hold is checked
 * after, with the rest of the pack (boot.ts packProblems, events.ts eventProblems).
 *
 * Throws when a file is not JSON, is not a set of pack parts, holds a part that is not one of
 * SEASON_PARTS or a part of the wrong shape, or adds an id (an upgrade's stat) that pack.json or
 * an earlier season file already has: a season never replaces anything by accident. The publish
 * log is public, so messages name a file by its place in the sorted list and an entry by its part
 * and id, never a file name or any text: `uploaded season 2 of 3: scenes 'winter_story_1' is also
 * in uploaded season 1`.
 * @example withUploadSeasons(upload, { packId: 'adult', version: '1.0.9' })
 */
export function withUploadSeasons(
  upload: readonly UploadFile[], opts: { packId: string; version: string },
): { upload: UploadFile[]; seasons: number } {
  const files = upload.filter((f) => UPLOAD_SEASON.test(f.name)).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (files.length === 0) return { upload: [...upload], seasons: 0 };
  const packFile = upload.find((f) => f.name === 'pack.json');
  let pack: Obj;
  if (!packFile) pack = emptyPack(opts.packId, opts.version) as unknown as Obj;
  else {
    // The parser's own message quotes the file, and the log is public.
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(packFile.data));
    } catch {
      throw new Error('pack.json is not JSON');
    }
    if (!isObj(parsed)) throw new Error('pack.json is not a pack');
    pack = parsed;
  }

  /** Where each entry came from, by "<part> <id>": 0 for pack.json, k for uploaded season k. */
  const from = new Map<string, number>();
  const claim = (part: string, id: string, k: number, label: string): void => {
    const was = from.get(`${part} ${id}`);
    if (was === 0) throw new Error(`${label}: ${part} '${id}' is already in pack.json`);
    if (was !== undefined) throw new Error(`${label}: ${part} '${id}' is also in uploaded season ${was}`);
    from.set(`${part} ${id}`, k);
  };
  const stat = (u: unknown): string | null => (isObj(u) && typeof u.stat === 'string' ? u.stat : null);
  for (const c of COLLECTIONS) if (isObj(pack[c])) for (const id of Object.keys(pack[c])) from.set(`${c} ${id}`, 0);
  if (Array.isArray(pack.upgrades)) for (const u of pack.upgrades) if (stat(u) !== null) from.set(`upgrades ${stat(u)}`, 0);

  files.forEach((f, i) => {
    const k = i + 1;
    const label = `uploaded season ${k} of ${files.length}`;
    let season: unknown;
    try {
      season = JSON.parse(new TextDecoder().decode(f.data));
    } catch {
      throw new Error(`${label} is not JSON`);
    }
    if (!isObj(season)) throw new Error(`${label} is not a set of pack parts`);
    for (const key of Object.keys(season)) {
      if (!SEASON_PARTS.includes(key) && !IGNORED.has(key)) throw new Error(`${label} has a part that is not one of ${SEASON_PARTS.join(', ')}`);
    }
    for (const c of COLLECTIONS) {
      const part = season[c];
      if (part === undefined) continue;
      if (!isObj(part)) throw new Error(`${label}: ${c} is not a set by id`);
      for (const id of Object.keys(part)) claim(c, id, k, label);
      pack[c] = { ...(isObj(pack[c]) ? pack[c] : {}), ...part };
    }
    const ups = season.upgrades;
    if (ups !== undefined) {
      if (!Array.isArray(ups)) throw new Error(`${label}: upgrades is not a list`);
      for (const u of ups) {
        const s = stat(u);
        if (s === null) throw new Error(`${label}: an upgrade has no stat`);
        claim('upgrades', s, k, label);
      }
      pack.upgrades = [...(Array.isArray(pack.upgrades) ? pack.upgrades : []), ...ups];
    }
  });

  const out = upload.filter((f) => !UPLOAD_SEASON.test(f.name) && f.name !== 'pack.json');
  out.push({ name: 'pack.json', data: new TextEncoder().encode(JSON.stringify(pack as ContentPack)) });
  return { upload: out, seasons: files.length };
}
