// Reads one md script of design/narrative/scripts/ into ScriptLine[] (the grammar is described in
// that folder's README). Pure: it imports nothing but types, because the script editor app reuses
// it. Every mistake a writer can make in the md throws a ScriptMdError naming file and line, so a
// typo never turns into a silently wrong branch.
import type { ScriptLine } from './types';

/** A script md that cannot be read; `message` is `<file>:<line>: <what>`. */
export class ScriptMdError extends Error {
  constructor(file: string, line: number, what: string) {
    super(`${file}:${line}: ${what}`);
    this.name = 'ScriptMdError';
  }
}

/** One parsed script: the header's id and title, and its lines. */
export type ParsedScript = { id: string; title: string; lines: ScriptLine[] };

/** What the parser needs: the file name for messages, and speaker label (name or alias) to character id. */
export type ParseOptions = { file: string; cast: Record<string, string> };

const ID_BULLET = /^-\s*스크립트 ID[^:：]*[:：]\s*`([^`]+)`/;
const SPEAKER = /^\*\*(.+?):\*\*\s*(.*)$/;
const DIRECTIVE = /^\[([^:：\]]+)[:：]\s*(.*)\]$/;
const OPTION = /^>\s*(\d+)\.\s*(.*)$/;
const EFFECT = /\s*\[?→\s*(\S+)\s*호감도\s*([+-]\s*\d+)\]?\s*$/;
const BRANCH = /^\*\*\((\d+)\s*선택\)\*\*$/;
const QUOTED = /^["“](.*)["”]$/;

/** The header's first `---` line (0-based), or -1. */
function bodyStart(rows: string[]): number {
  return rows.findIndex((r) => r.trim() === '---');
}

/**
 * The script id of an md (the header's `스크립트 ID` bullet), or null when it has none. Cheap:
 * only the header is read.
 * @example scriptIdOf(md) // 'ch1_intro'
 */
export function scriptIdOf(md: string): string | null {
  const rows = md.split(/\r?\n/);
  const end = bodyStart(rows);
  for (const r of end < 0 ? [] : rows.slice(0, end)) {
    const m = ID_BULLET.exec(r.trim());
    if (m) return m[1];
  }
  return null;
}

/** A block of choices waiting for its branches. */
type Open = {
  /** Index of the line that carries the choices. */
  at: number;
  /** File line of the `> **선택지**` header. */
  row: number;
  /** The branch being read (1-based option number), or 0 before the first. */
  branch: number;
  seen: Set<number>;
  /** Last line index of every finished branch. */
  ends: number[];
  /** True once `**(합류)**` has come: the next line is where the branches rejoin. */
  joined: boolean;
};

/**
 * Parses one md script. Throws ScriptMdError (`<file>:<line>: <what>`) on a typo.
 * @example const { id, lines } = parseScriptMd(md, { file: 'ch1.md', cast: { 태호: 'taeho' } });
 */
export function parseScriptMd(md: string, opts: ParseOptions): ParsedScript {
  const { file, cast } = opts;
  const rows = md.split(/\r?\n/);
  const fail = (row: number, what: string): never => { throw new ScriptMdError(file, row, what); };

  const end = bodyStart(rows);
  if (end < 0) return fail(rows.length, 'no `---` line closing the header');
  const id = scriptIdOf(md);
  if (id === null) return fail(end + 1, 'the header has no `스크립트 ID` bullet with the id in backticks');
  const heading = rows.slice(0, end).find((r) => r.startsWith('#')) ?? '';
  const title = /「(.+?)」/.exec(heading)?.[1] ?? heading.replace(/^#+\s*/, '').trim();

  const lines: ScriptLine[] = [];
  let bg: string | undefined;
  let directions: string[] = [];
  let pendingRow = 0;
  /** The block of choices being answered, if any. */
  let open: Open | null = null;
  /** The option whose branch starts at the next line. */
  let startOf: { open: Open; n: number } | null = null;
  let finished = false;

  /** Adds a line, carrying the pending directives and resolving the gotos waiting for its index. */
  const push = (line: ScriptLine): void => {
    if (bg !== undefined) line.bg = bg;
    if (directions.length > 0) line.direction = directions.join(' / ');
    bg = undefined;
    directions = [];
    const idx = lines.length;
    lines.push(line);
    if (startOf) {
      lines[startOf.open.at].choice![startOf.n - 1].goto = idx;
      startOf = null;
    }
    if (open?.joined) {
      for (const e of open.ends) lines[e].goto = idx;
      open = null;
    }
  };

  /** Ends the branch being read (it must hold a line). */
  const closeBranch = (row: number): void => {
    if (!open || open.branch === 0) return;
    if (lines.length - 1 < open.ends.length || startOf) fail(row, `branch (${open.branch} 선택) has no line`);
    open.ends.push(lines.length - 1);
  };

  for (let i = end + 1; i < rows.length; i++) {
    const row = i + 1;
    const s = rows[i].trim();
    if (s === '') continue;
    if (finished) fail(row, 'text after the scene end line');
    if (s === '---') fail(row, 'a second `---` line in the body');
    if (s.startsWith('#')) fail(row, `a heading in the body (the header holds the title): ${s}`);

    if (s.startsWith('>')) {
      if (!/^>\s*\*\*선택지\*\*$/.test(s)) fail(row, `a ">" line outside a choice block: ${s}`);
      if (open) fail(row, 'a choice block inside a branch (or before the previous one rejoined)');
      if (lines.length === 0) fail(row, 'a choice block with no line before it');
      if (lines[lines.length - 1].choice) fail(row, 'two choice blocks on one line');
      const options: NonNullable<ScriptLine['choice']> = [];
      while (i + 1 < rows.length && rows[i + 1].trim().startsWith('>')) {
        i++;
        const o = OPTION.exec(rows[i].trim());
        if (!o) { fail(i + 1, `not a choice option ("> N. text"): ${rows[i].trim()}`); continue; }
        if (Number(o[1]) !== options.length + 1) fail(i + 1, `option ${o[1]} out of order, expected ${options.length + 1}`);
        let text = o[2];
        let affection: { char: string; delta: number } | undefined;
        const e = EFFECT.exec(text);
        if (e) {
          const char = cast[e[1]];
          if (!char) fail(i + 1, `unknown name '${e[1]}' in a choice effect`);
          affection = { char, delta: Number(e[2].replace(/\s/g, '')) };
          text = text.slice(0, e.index);
        } else if (text.includes('→')) {
          fail(i + 1, `a choice effect must read "→ 이름 호감도 +N": ${text}`);
        }
        const q = QUOTED.exec(text.trim());
        options.push({ text: q ? q[1] : text.trim(), goto: -1, ...(affection ? { affection } : {}) });
      }
      if (options.length === 0) fail(row, 'a choice block with no options');
      lines[lines.length - 1].choice = options;
      open = { at: lines.length - 1, row, branch: 0, seen: new Set(), ends: [], joined: false };
      continue;
    }

    const b = BRANCH.exec(s);
    if (b) {
      const n = Number(b[1]);
      if (!open) fail(row, `(${n} 선택) with no choice block before it`);
      const o = open as Open;
      if (o.joined) fail(row, `(${n} 선택) after (합류)`);
      closeBranch(row);
      if (n < 1 || n > lines[o.at].choice!.length) fail(row, `(${n} 선택) but the choice has ${lines[o.at].choice!.length} options`);
      if (o.seen.has(n)) fail(row, `(${n} 선택) twice`);
      o.seen.add(n);
      o.branch = n;
      startOf = { open: o, n };
      continue;
    }

    if (s === '**(합류)**') {
      if (!open) fail(row, '(합류) with no choice block before it');
      const o = open as Open;
      if (o.joined) fail(row, '(합류) twice');
      closeBranch(row);
      const choices = lines[o.at].choice!;
      for (let n = 1; n <= choices.length; n++) if (!o.seen.has(n)) fail(row, `option ${n} of the choice at line ${o.row} has no (${n} 선택) branch`);
      o.joined = true;
      continue;
    }

    if (open && !open.joined && open.branch === 0) fail(row, `text between a choice block (line ${open.row}) and its first (N 선택)`);

    if (s.startsWith('[')) {
      if (s.startsWith('[장면 끝')) {
        if (lines.length === 0 || directions.length > 0 || bg !== undefined) fail(row, 'the scene end with no line before it');
        if (open) fail(row, `the scene ends inside the choice block of line ${open.row}, which has no (합류)`);
        lines[lines.length - 1].end = true;
        finished = true;
        continue;
      }
      const d = DIRECTIVE.exec(s);
      if (!d) { fail(row, `a directive must read [name: text]: ${s}`); continue; }
      const [, name, value] = d;
      if (directions.length === 0 && bg === undefined) pendingRow = row;
      if (name.trim() === '배경') bg = value.trim();
      else if (name.trim() === '연출') directions.push(value.trim());
      else directions.push(`${name.trim()}: ${value.trim()}`);
      continue;
    }

    const sp = SPEAKER.exec(s);
    if (sp) {
      const label = sp[1].trim();
      const line: ScriptLine = { speaker: label, text: sp[2].trim() };
      if (cast[label]) line.portrait = [{ char: cast[label], pos: 'center' }];
      push(line);
      continue;
    }
    const q = QUOTED.exec(s);
    if (q) { push({ speaker: '{{user}}', text: q[1].trim() }); continue; }
    if (s.includes('**')) fail(row, `a "**" in a narration line (a speaker line reads "**이름:** 대사"): ${s}`);
    push({ text: s });
  }

  if (open) {
    const o = open as Open;
    fail(rows.length, `the choice block of line ${o.row} has no (합류)`);
  }
  if (bg !== undefined || directions.length > 0) fail(pendingRow, 'a directive with no line after it');
  if (lines.length === 0) fail(end + 1, 'the script has no lines');
  return { id, title, lines };
}
