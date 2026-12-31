// Document-level helpers the screens use: new file template, header edits, kind changes, lookups.
import type { Item, ItemKind, ScriptDoc } from './model';
import { parse } from './parse';

/** The script id a new doc starts with, until the user types its own. */
export const PLACEHOLDER_ID = 'new_script';

/** The md for "새 대본": a header in the drafts' style and an empty body. */
export function newDocMarkdown(d: Date, title = '새 대본'): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `# ${title}\n\n- 작성일: ${day} · 상태: 초안\n- 스크립트 ID(예정): \`${PLACEHOLDER_ID}\`\n\n---\n\n`;
}

/** Replaces the file header (raw md lines) and re-reads the title and first script id from it. */
export function setHeader(doc: ScriptDoc, text: string): ScriptDoc {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  if (!lines.includes('---')) lines.push('', '---');
  const probe = parse(`${lines.join('\n')}\n`);
  const scripts = doc.scripts.slice();
  scripts[0] = { ...scripts[0], scriptId: probe.scripts[0].scriptId };
  return { ...doc, header: lines, title: probe.title, scripts };
}

/** Changes the `## name (\`id\`)` line of a later script. */
export function setHeading(doc: ScriptDoc, scriptIdx: number, heading: string): ScriptDoc {
  const h = heading.startsWith('## ') ? heading : `## ${heading}`;
  const scripts = doc.scripts.slice();
  scripts[scriptIdx] = { ...scripts[scriptIdx], heading: h, scriptId: /`([A-Za-z0-9_]+)`/.exec(h)?.[1] ?? null };
  return { ...doc, scripts };
}

/** The line's text whatever its kind ('' for a choice). */
export function textOf(it: Item): string {
  switch (it.kind) {
    case 'memo': return it.raw;
    case 'choice': return '';
    default: return it.text;
  }
}

/** Turns a text line into another text kind (speech needs `speaker`), keeping id, gap and text. */
export function convert(it: Item, kind: Extract<ItemKind, 'speech' | 'player' | 'narration'>, speaker = ''): Item {
  const base = { id: it.id, gap: it.gap, text: textOf(it) };
  if (kind === 'speech') return { ...base, kind, speaker };
  if (kind === 'player') return { ...base, kind, open: it.kind === 'player' ? it.open : '"', close: it.kind === 'player' ? it.close : '"' };
  return { ...base, kind };
}

function walk(items: Item[], f: (it: Item) => void): void {
  for (const it of items) {
    f(it);
    if (it.kind === 'choice') for (const o of it.options) if (o.branch) walk(o.branch, f);
  }
}

/** Every speaker name in the document, most used first. */
export function speakersIn(doc: ScriptDoc): string[] {
  const n = new Map<string, number>();
  for (const s of doc.scripts) walk(s.items, it => { if (it.kind === 'speech') n.set(it.speaker, (n.get(it.speaker) ?? 0) + 1); });
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

/** Every `[배경: …]` / `[연출: …]` description in the document, in order of appearance, no repeats. */
export function descriptionsIn(doc: ScriptDoc): { tag: string; text: string }[] {
  const seen = new Set<string>();
  const out: { tag: string; text: string }[] = [];
  for (const s of doc.scripts) walk(s.items, it => {
    if (it.kind === 'direction' && ['배경', '연출'].includes(it.tag.trim()) && !seen.has(it.text)) {
      seen.add(it.text);
      out.push({ tag: it.tag, text: it.text });
    }
  });
  return out;
}

/** Number of lines that hold text (speech, player, narration), branches included. */
export function lineCount(doc: ScriptDoc): number {
  let n = 0;
  for (const s of doc.scripts) walk(s.items, it => { if (it.kind === 'speech' || it.kind === 'player' || it.kind === 'narration') n += 1; });
  return n;
}

/** The mark a frame puts on each line still to be written (U+270E), with the writer's direction after it. */
export const FRAME_MARK = '\u270E';

/** Directive tags the game never shows: a ✎ in them is a note to the writer, never a line to write. */
const UNSHOWN_TAGS: ReadonlySet<string> = new Set(['메모', '효과음', '음악']);

/** True when a line's text (an option's with its quotes) still carries the frame mark. */
export function isFrameText(text: string): boolean {
  return text.includes(FRAME_MARK);
}

/**
 * True when a row still waits for its line (✎ in its text, or a speech's speaker): any row but a
 * memo, a `[메모]`/`[효과음]`/`[음악]` row or a choice (its options count one by one). The content
 * publish log (the game's src/core/frameMarks.ts) counts the same rows.
 */
export function isFrameItem(it: Item): boolean {
  if (it.kind === 'memo' || it.kind === 'choice' || (it.kind === 'direction' && UNSHOWN_TAGS.has(it.tag.trim()))) return false;
  return isFrameText(it.text) || (it.kind === 'speech' && isFrameText(it.speaker));
}

/** A place to write in: its script and the editor's edit key (the row id, or `o:` + the option id). */
export type FrameSlot = { scriptIdx: number; key: string };

/** Every row and choice option in the order the editor shows them, each with whether it is a frame slot. */
function places(doc: ScriptDoc): (FrameSlot & { frame: boolean })[] {
  const out: (FrameSlot & { frame: boolean })[] = [];
  doc.scripts.forEach((s, scriptIdx) => walk(s.items, it => {
    out.push({ scriptIdx, key: it.id, frame: isFrameItem(it) });
    if (it.kind === 'choice') for (const o of it.options) out.push({ scriptIdx, key: `o:${o.id}`, frame: isFrameText(o.text) || isFrameText(o.effects ?? '') });
  }));
  return out;
}

/**
 * The edit key (a row id, or `o:` and an option id) nearest before `key` in `before`'s order that is
 * still in `after`, or null when none is: where to go on from after `key` went (review).
 */
export function keyBefore(before: ScriptDoc, after: ScriptDoc, key: string): string | null {
  const all = places(before).map(p => p.key);
  const live = new Set(places(after).map(p => p.key));
  for (let i = all.indexOf(key) - 1; i >= 0; i--) if (live.has(all[i])) return all[i];
  return null;
}

/** True when the edit key `key` (a row id, or `o:` and an option id) is in `doc`. */
export function hasKey(doc: ScriptDoc, key: string): boolean {
  return places(doc).some(p => p.key === key);
}

/**
 * The rows and choice options that still carry ✎, in the order the editor shows them (a choice's
 * options before its branches). `[메모]`, `[효과음]` and `[음악]` rows never count.
 * @example frameSlots(parse(md)).length // lines left to write
 */
export function frameSlots(doc: ScriptDoc): FrameSlot[] {
  return places(doc).filter(p => p.frame).map(({ scriptIdx, key }) => ({ scriptIdx, key }));
}

/**
 * The first frame slot after the row or option `after` (an edit key), wrapping to the first one;
 * from the start when `after` is null or gone. Null when nothing carries ✎.
 * @example nextFrame(doc, editing) // { scriptIdx: 0, key: 'o:k3' }
 */
export function nextFrame(doc: ScriptDoc, after: string | null): FrameSlot | null {
  const all = places(doc);
  const at = after === null ? -1 : all.findIndex(p => p.key === after);
  const hit = all.slice(at + 1).find(p => p.frame) ?? all.find(p => p.frame);
  return hit ? { scriptIdx: hit.scriptIdx, key: hit.key } : null;
}
