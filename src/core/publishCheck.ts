// The checks a content release passes before anything is written (tools/content/publish.mjs,
// docs/handoff/06-distribution.md §4, docs/handoff/09-season-events.md §9), in the order publish
// runs them: the author's season files (uploadSeasons.ts), the script server's md files
// (uploadScripts.ts), the pack the game would boot with (boot.ts packProblems over the base pack),
// then its season events (events.ts dropBadEvents: the game would leave a bad one out, so the
// release stops instead). The first stage that fails ends the checks, and what it says is the
// public log's text: content ids and a file's place in the sorted list, never a file's name or
// its text. Pure: the upload comes in as bytes. No Phaser.
import { emptyPack, type UploadFile } from './distribution';
import { packProblems } from './boot';
import { dropBadEvents } from './events';
import { mergePacks } from './packMerge';
import type { ContentPack } from './types';
import { withUploadScripts } from './uploadScripts';
import { withUploadSeasons } from './uploadSeasons';

/** The most problems a failed stage lists after its heading line (the count in the heading is all of them). */
export const PUBLISH_PROBLEMS_SHOWN = 20;

/** What the checks found: the release's upload when every stage passed, else the lines the log prints. */
export type PublishCheck =
  | {
    ok: true;
    /** The upload with the season files and the md scripts taken into its `pack.json`: what the release is built from. */
    upload: UploadFile[];
    /** How many season files and md scripts were read into it. */
    seasons: number;
    scripts: number;
    /** The pack.json the release ships, as the game reads it. */
    pack: ContentPack;
  }
  | {
    ok: false;
    /** The lines the log prints, the stage's heading first. */
    log: string[];
  };

/** An error's message, or the thrown value as text. */
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A failed stage's log: its heading with the count, then the first PUBLISH_PROBLEMS_SHOWN problems. */
const listed = (heading: string, problems: readonly string[]): string[] =>
  [`${heading} (${problems.length} problems):`, ...problems.slice(0, PUBLISH_PROBLEMS_SHOWN)];

/**
 * Runs the release checks over the upload folder's `files` (names relative to it, `/`-separated)
 * in publish's order, stopping at the first stage that fails. `base` gives a fresh copy of the base
 * pack (content.ts loadBasePack) each time a stage needs one. The pack checked is the upload's
 * `pack.json` after the season files and scripts are read into it, or an empty pack `packId` /
 * `version` when there is none, as buildRelease ships it.
 * @example const check = checkUpload(loadBasePack, files, { packId: 'adult', version: '1.0.9' }); if (!check.ok) console.error(check.log.join('\n'));
 */
export function checkUpload(
  base: () => ContentPack, files: readonly UploadFile[], opts: { packId: string; version: string },
): PublishCheck {
  let seasoned: UploadFile[], seasons: number;
  try {
    ({ upload: seasoned, seasons } = withUploadSeasons(files, opts));
  } catch (e) {
    // The message names the file by its place in the list and an entry by its id, never a name or text.
    return { ok: false, log: [`the uploaded seasons could not be read: ${messageOf(e)}`] };
  }
  let upload: UploadFile[], scripts: number;
  try {
    ({ upload, scripts } = withUploadScripts(base(), seasoned, opts));
  } catch (e) {
    // The message names the file by its place in the list and the line, never its name or text.
    return { ok: false, log: [`the uploaded scripts could not be read: ${messageOf(e)}`] };
  }
  const bytes = upload.find((f) => f.name === 'pack.json')?.data ?? new TextEncoder().encode(JSON.stringify(emptyPack(opts.packId, opts.version)));
  let pack: ContentPack, problems: string[];
  try {
    pack = JSON.parse(new TextDecoder().decode(bytes)) as ContentPack;
    problems = packProblems(base(), pack);
  } catch (e) {
    return { ok: false, log: listed('pack.json would not boot', [`pack.json: ${messageOf(e)}`]) };
  }
  // The problems name content ids, not content text.
  if (problems.length > 0) return { ok: false, log: listed('pack.json would not boot', problems) };
  // The game boots without a bad season event (boot.ts loadContent); a release must have none.
  const events = dropBadEvents(mergePacks([base(), pack])).warnings;
  // Like the pack's problems, these name ids, never an event's text.
  if (events.length > 0) return { ok: false, log: listed('pack.json has season events the game would leave out', events) };
  return { ok: true, upload, seasons, scripts, pack };
}
