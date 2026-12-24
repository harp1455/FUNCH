// The checks a content release passes before anything is written (tools/content/publish.mjs,
// docs/handoff/06-distribution.md §4, docs/handoff/09-season-events.md §9), in the order publish
// runs them: the uploaded pack.json reads as JSON (distribution.ts uploadPack), the author's season
// files (uploadSeasons.ts), the script server's md files (uploadScripts.ts), the pack the game
// would boot with (boot.ts packProblems over the base pack), then its season events (events.ts
// dropBadEvents: the game would leave a bad one out, so the release stops instead). The first stage
// that fails ends the checks, and what it says is the public log's text: content ids and a file's
// place in the sorted list, never a file's name or its text. So only the messages the checks write
// themselves (UploadError, the problem lists) are printed; an engine's own message, which can quote
// the bytes it stopped on, never is. Pure: the upload comes in as bytes. No Phaser.
import { UploadError, uploadPack, type UploadFile } from './distribution';
import { PACK_MALFORMED, packProblems } from './boot';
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

/**
 * What the log says of an error the checks did not write themselves (not an UploadError): its kind
 * (`TypeError`), never its message, which can quote the upload (JSON.parse's quotes the file).
 * @example UNEXPECTED_TEXT('TypeError') // 'an unexpected TypeError (its message is not shown: the log is public)'
 */
export const UNEXPECTED_TEXT = (kind: string): string => `an unexpected ${kind} (its message is not shown: the log is public)`;

/** The line the log prints for a pack whose shape stops the boot check (boot.ts PACK_MALFORMED, without the engine's message). */
export const PUBLIC_MALFORMED = `${PACK_MALFORMED} (a part of it has the wrong shape; the engine's message is not shown: the log is public)`;

/** What the public log may say of error `e`: an UploadError's message, else only its kind (UNEXPECTED_TEXT). */
function publicMessage(e: unknown): string {
  if (e instanceof UploadError) return e.message;
  return UNEXPECTED_TEXT(e instanceof Error ? e.name : typeof e);
}

/** A boot problem as the public log prints it: PUBLIC_MALFORMED for a malformed pack's line (it carries the engine's message), else as it is (ids only). */
const publicProblem = (line: string): string => (line.startsWith(PACK_MALFORMED) ? PUBLIC_MALFORMED : line);

/** A failed stage's log: its heading with the count, then the first PUBLISH_PROBLEMS_SHOWN problems. */
const listed = (heading: string, problems: readonly string[]): string[] =>
  [`${heading} (${problems.length} problems):`, ...problems.slice(0, PUBLISH_PROBLEMS_SHOWN)];

/**
 * Runs the release checks over the upload folder's `files` (names relative to it, `/`-separated)
 * in publish's order, stopping at the first stage that fails. `base` gives a fresh copy of the base
 * pack (content.ts loadBasePack) each time a stage needs one. The pack checked is the upload's
 * `pack.json` after the season files and scripts are read into it, or an empty pack `packId` /
 * `version` when there is none, as buildRelease ships it. A `pack.json` that is not JSON (or not
 * an object) stops the checks first, under the boot heading: 'pack.json is not JSON'. Never throws:
 * an error no check expected becomes its stage's line, by its kind alone (UNEXPECTED_TEXT).
 * @example const check = checkUpload(loadBasePack, files, { packId: 'adult', version: '1.0.9' }); if (!check.ok) console.error(check.log.join('\n'));
 */
export function checkUpload(
  base: () => ContentPack, files: readonly UploadFile[], opts: { packId: string; version: string },
): PublishCheck {
  const BOOT = 'pack.json would not boot';
  try {
    // Read once before anything else, so a broken pack.json says the same with or without seasons and scripts.
    uploadPack(files, opts);
  } catch (e) {
    return { ok: false, log: listed(BOOT, [publicMessage(e)]) };
  }
  let seasoned: UploadFile[], seasons: number;
  try {
    ({ upload: seasoned, seasons } = withUploadSeasons(files, opts));
  } catch (e) {
    // The message names the file by its place in the list and an entry by its id, never a name or text.
    return { ok: false, log: [`the uploaded seasons could not be read: ${publicMessage(e)}`] };
  }
  let upload: UploadFile[], scripts: number;
  try {
    ({ upload, scripts } = withUploadScripts(base(), seasoned, opts));
  } catch (e) {
    // The message names the file by its place in the list and the line, never its name or text.
    return { ok: false, log: [`the uploaded scripts could not be read: ${publicMessage(e)}`] };
  }
  let pack: ContentPack, problems: string[];
  try {
    // An object by now: uploadPack read it, and the stages above wrote it back with JSON.stringify.
    pack = uploadPack(upload, opts) as unknown as ContentPack;
    // The problems name content ids, not content text; a malformed pack's line loses the engine's message.
    problems = packProblems(base(), pack).map(publicProblem);
  } catch (e) {
    return { ok: false, log: listed(BOOT, [publicMessage(e)]) };
  }
  if (problems.length > 0) return { ok: false, log: listed(BOOT, problems) };
  // The game boots without a bad season event (boot.ts loadContent); a release must have none.
  let events: string[];
  try {
    events = dropBadEvents(mergePacks([base(), pack])).warnings;
  } catch (e) {
    return { ok: false, log: listed('pack.json has season events the game would leave out', [publicMessage(e)]) };
  }
  // Like the pack's problems, these name ids, never an event's text.
  if (events.length > 0) return { ok: false, log: listed('pack.json has season events the game would leave out', events) };
  return { ok: true, upload, seasons, scripts, pack };
}
