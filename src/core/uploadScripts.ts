import { castOf, mergePacks } from './content';
import { UploadError, uploadPack, type UploadFile } from './distribution';
import { FRAME_MARK, frameMarksOf, type FrameMarks } from './frameMarks';
import { ScriptMdError, parseScriptsMd } from './scriptMd';
import type { ContentPack, ScriptLine } from './types';

/** A script md the script server wrote into the upload folder: `scripts/<name>.md`. */
export const UPLOAD_SCRIPT = /^scripts\/[^/]+\.md$/;

/** The header bullet that holds a locked 결속 장면's teaser: `- 예고: …오늘은 나한테 맡겨`. */
const TEASER_BULLET = /^-\s*예고\s*[:：]\s*(.*)$/;

/**
 * The teaser in an md's header (the rows before its first `---`): the text of its `- 예고: …`
 * bullet, trimmed, or null when it has none, leaves it empty or still holds the frame mark ✎ (a
 * slot to write, never shown to players: core/frameMarks.ts FRAME_MARK). 회상 shows it on the scene's
 * locked card (통합 할 일 5). The game's script parser ignores header bullets, so the script
 * editor reads a script with one as it reads any other.
 * @example teaserOf('# 강태호 · 1단계\n\n- 스크립트 ID: `taeho_adult_1`\n- 예고: …오늘은 나한테 맡겨\n\n---\n') // '…오늘은 나한테 맡겨'
 */
export function teaserOf(md: string): string | null {
  for (const row of md.split(/\r?\n/)) {
    const r = row.trim();
    if (r === '---') return null;
    const m = TEASER_BULLET.exec(r);
    if (m) return m[1].trim() === '' || m[1].includes(FRAME_MARK) ? null : m[1].trim();
  }
  return null;
}

/**
 * Puts the upload folder's script md files (written by the script server, docs/handoff/06-distribution.md
 * §7) into its pack: every script of every `scripts/*.md` is read with the game's parser (speaker
 * names from the base pack and the uploaded pack) and set in the pack's `scripts` by id, over a
 * script of the same id in `pack.json`; the title each one shows (scriptMd.ts `shown`) goes in the
 * pack's `scriptTitles`, an empty one for a script whose heading has no 「」 (so that the base
 * pack's title for a bundled script never shows over it when the game merges the two); the
 * teaser of a file's header (teaserOf) goes in `scriptTeasers` for the file's first script.
 * Returns the upload files with the md files taken out and
 * `pack.json` written anew (an empty pack `packId`/`version` when there was none), unchanged when
 * there is no md file; how many scripts were read; and `frames`, the scripts that still have ✎
 * lines to write (frameMarks.ts frameMarksOf over every md read, sorted by id; a notice for the
 * author, never a reason to stop).
 *
 * The publish log is public, so errors name the file by its place in the sorted list and the line,
 * never its name or text: `uploaded script 2 of 3, line 14 cannot be read`. Throws as well when two
 * files hold the same script id, and when pack.json is not JSON or not a pack (distribution.ts
 * uploadPack). Each of these is an UploadError.
 * @example withUploadScripts(loadBasePack(), upload, { packId: 'adult', version: '1.0.9' })
 */
export function withUploadScripts(
  base: ContentPack, upload: readonly UploadFile[], opts: { packId: string; version: string },
): { upload: UploadFile[]; scripts: number; frames: FrameMarks[] } {
  const md = upload.filter((f) => UPLOAD_SCRIPT.test(f.name)).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (md.length === 0) return { upload: [...upload], scripts: 0, frames: [] };
  // 'pack.json is not JSON' / 'is not a pack', never the parser's message: it quotes the file, and the log is public.
  const pack = uploadPack(upload, opts) as unknown as ContentPack;
  const cast = castOf(mergePacks([base, pack]));
  const scripts: Record<string, ScriptLine[]> = {};
  const titles: Record<string, string> = {};
  const teasers: Record<string, string> = {};
  const from: Record<string, number> = {};
  const frames: FrameMarks[] = [];
  md.forEach((f, k) => {
    const label = `uploaded script ${k + 1} of ${md.length}`;
    const text = new TextDecoder().decode(f.data);
    let parsed;
    try {
      parsed = parseScriptsMd(text, { file: label, cast });
    } catch (e) {
      if (!(e instanceof ScriptMdError)) throw e;
      const line = /^.*:(\d+): /.exec(e.message)?.[1] ?? '?';
      throw new UploadError(`${label}, line ${line} cannot be read (the script editor's 게임 검사 shows why)`);
    }
    for (const s of parsed) {
      if (from[s.id] !== undefined) throw new UploadError(`script id '${s.id}' is in uploaded scripts ${from[s.id]} and ${k + 1} of ${md.length}`);
      from[s.id] = k + 1;
      scripts[s.id] = s.lines;
      titles[s.id] = s.shown ?? '';
    }
    const teaser = teaserOf(text);
    if (teaser !== null && parsed.length > 0) teasers[parsed[0].id] = teaser;
    frames.push(...frameMarksOf(text));
  });
  // Ids are unique across the files by now (a second one stops above), so the order is total.
  frames.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  pack.scripts = { ...(pack.scripts ?? {}), ...scripts };
  // A script md's title goes with it (critique 47), over pack.json's title for it; '' shows none.
  pack.scriptTitles = { ...(pack.scriptTitles ?? {}), ...titles };
  // A locked 결속 장면's teaser goes with its script too (통합 할 일 5); a pack with none gets no key.
  if (Object.keys(teasers).length > 0) pack.scriptTeasers = { ...(pack.scriptTeasers ?? {}), ...teasers };
  const out = upload.filter((f) => !UPLOAD_SCRIPT.test(f.name) && f.name !== 'pack.json');
  out.push({ name: 'pack.json', data: new TextEncoder().encode(JSON.stringify(pack)) });
  return { upload: out, scripts: Object.keys(scripts).length, frames };
}
