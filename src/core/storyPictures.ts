// Which pictures only a story shows: the CGs (cg_…) and the backgrounds of data/backdrops.json.
// They are 2560x1440 each, so boot does not load them with the rest (BootScene.loadArt): a story
// reads its own as it opens (StoryScene). The event checks (events.ts eventProblems) use the same
// test to refuse such a picture as an event's art, which the lobby, the hub and the notice show
// from the textures boot loaded. Pure: no Phaser.
import table from '../../data/backdrops.json';

/** The backgrounds a place in words can get (data/backdrops.json), in the table's order. */
export const BACKDROP_KEYS: readonly string[] = table.rows.map((r) => r.key);

/**
 * True for a picture only a story shows (a CG, or a background of the table): it is loaded when its
 * story opens, never at boot.
 * @example isStoryPicture('cg_taeho_gym_01') // true
 * @example isStoryPicture('event_winter') // false
 */
export function isStoryPicture(key: string): boolean {
  return key.startsWith('cg_') || BACKDROP_KEYS.includes(key);
}
