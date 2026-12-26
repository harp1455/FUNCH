// Finds the lines of a script md that are still to be written: a frame (틀) is an ordinary script md
// whose slots carry the mark ✎ (tools/script-editor/FORMAT.md "틀(✎) 줄"). The game's parser reads
// ✎ as text, so a frame passes every check; this module only tells which lines still have it, by
// script id and file line, never by their text (the content publish log is public). Pure: it
// imports nothing but scriptMd's id reader, because it reads rows the way scriptMd.ts splits them.
import { scriptIdsOf } from './scriptMd';

/**
 * The mark a frame puts on each line a writer still has to write (U+270E).
 * @example `**무진:** ${FRAME_MARK}1 아무 일이나 시켜 달라고 고집한다.`
 */
export const FRAME_MARK = '✎';

/** One script's lines that still carry FRAME_MARK: its id, and their 1-based file lines, in order. */
export type FrameMarks = { id: string; lines: number[] };

/**
 * A directive the screen never shows (scriptMd.ts DIRECTIVE and UNSHOWN): a note `[메모: …]` or a
 * sound cue `[효과음: …]` / `[음악: …]`, which may hold ✎ notes freely. Kept in step with scriptMd.ts
 * by hand, as that file may not change (the script editor vendors a byte-identical copy).
 */
const DIRECTIVE = /^\[([^:：\]]+)[:：]\s*(.*)\]$/;
const UNSHOWN: ReadonlySet<string> = new Set(['메모', '효과음', '음악']);
/** A choice block's head, `> **선택지 (…)**` (scriptMd.ts CHOICE_HEAD): never shown, so its words are a note too. */
const CHOICE_HEAD = /^>\s*\*\*선택지[^*]*\*\*$/;

/**
 * True when trimmed row `s` puts nothing of its own on screen: an unshown directive or a choice
 * head (the script editor's frame count, tools/script-editor/src/core/docs.ts isFrameItem, skips
 * the same rows, so the editor and the publish log count alike; the one split is a row starting
 * `-` with no space after it, which the game shows as narration and the editor keeps as a memo).
 */
function unshown(s: string): boolean {
  if (CHOICE_HEAD.test(s)) return true;
  const d = DIRECTIVE.exec(s);
  return d !== null && UNSHOWN.has(d[1].trim());
}

/**
 * The scripts of an md that still have FRAME_MARK lines, in file order, each with the 1-based file
 * lines that carry it. Meant for an md that parseScriptsMd read: rows split as the parser splits
 * them (`\n` or `\r\n`), the header (above the first `---` row) never counts, the first script's
 * body runs to the next `---` row, and each further script starts after its `## 제목 (`id`)`
 * heading (which never counts either). A body row counts when it holds FRAME_MARK anywhere (speech,
 * narration, the player's quoted line, a choice option, `[연출: …]` or another shown directive, an
 * end marker), unless it is a `[메모: …]`, `[효과음: …]` or `[음악: …]` row or a choice block's head
 * `> **선택지 …**`, which the screen never shows. Scripts with no counted row are left out.
 * An md the parser would refuse (no header id, a `---` without its heading) gives [].
 * @example frameMarksOf(md) // [{ id: 'taeho_adult_1', lines: [9, 11, 14] }]
 * @example frameMarksOf(finishedMd) // []
 */
export function frameMarksOf(md: string): FrameMarks[] {
  const rows = md.split(/\r?\n/);
  const ids = scriptIdsOf(md);
  const start = rows.findIndex((r) => r.trim() === '---');
  if (start < 0) return [];
  const marks: number[][] = [[]];
  for (let i = start + 1; i < rows.length; i++) {
    const s = rows[i].trim();
    if (s === '---') {
      // the next script: its heading is the next filled row, which is not body
      marks.push([]);
      while (i + 1 < rows.length && rows[i + 1].trim() === '') i++;
      i++;
      continue;
    }
    if (s.includes(FRAME_MARK) && !unshown(s)) marks[marks.length - 1].push(i + 1);
  }
  // scriptIdsOf names the header's script and each `---` + heading; any gap means the parser would refuse it
  if (ids.length !== marks.length) return [];
  return marks.flatMap((lines, k) => (lines.length > 0 ? [{ id: ids[k], lines }] : []));
}
