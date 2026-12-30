// Reads the md scripts of design/narrative/scripts/ into ScriptLine[] (the grammar is described in
// that folder's README and in the script editor's FORMAT.md, which is the shared format). Pure: it
// imports nothing but types, because the script editor app reuses it. Every mistake a writer can
// make in the md throws a ScriptMdError naming file and line, so a typo never turns into a silently
// wrong branch.
import type { ScriptLine } from './types';

/** A script md that cannot be read; `message` is `<file>:<line>: <what>`. */
export class ScriptMdError extends Error {
  constructor(file: string, line: number, what: string) {
    super(`${file}:${line}: ${what}`);
    this.name = 'ScriptMdError';
  }
}

/**
 * One parsed script: the id and title, its lines, and the title a scene shows (critique 47):
 * `shown` is the 「」 part of the header's heading (`# 챕터 1 · 장면 1 「발령」 대본 초안` → 발령), or
 * the heading of a further script (`## 늑대의 체온 (`id`)`, 「」 taken off); absent when the header's
 * heading has no 「」, so a working title such as "대본 초안" is never put on screen.
 */
export type ParsedScript = { id: string; title: string; shown?: string; lines: ScriptLine[] };

/** What the parser needs: the file name for messages, and speaker label (name or alias) to character id. */
export type ParseOptions = { file: string; cast: Record<string, string> };

const ID_BULLET = /^-\s*스크립트 ID[^:：]*[:：]\s*`([^`]+)`/;
const SPEAKER = /^\*\*(.+?):\*\*\s*(.*)$/;
const DIRECTIVE = /^\[([^:：\]]+)[:：]\s*(.*)\]$/;
/** The seam of two directives on one line, inside what DIRECTIVE took for the first one's text. */
const SECOND = /\]\s*\[[^:：\]]+[:：]/;
const OPTION = /^>\s*(\d+)\.\s*(.*)$/;
const AFFECTION = /^(.+?)\s*호감도\s*([+\-−])\s*(\d+)$/;
const FLAGS = /^플래그\s+(.+)$/;
const CHOICE_HEAD = /^>\s*\*\*선택지[^*]*\*\*$/;
/** The heading of a further script in the same file: `## 제목 (`id`)`. */
const SCRIPT_HEAD = /^##\s+(.+?)\s*\(\s*`([^`]+)`\s*\)\s*$/;
const BRANCH = /^\*\*\((\d+)\s*선택\)\*\*$/;
const QUOTED = /^["“](.*)["”]$/;
/** A CG's picture key, and the word that closes one. */
const CG_KEY = /^cg_[a-z0-9]+(?:_[a-z0-9]+)*$/;
const CG_CLOSE = '닫기';
/** `[모습: 무진 수인]`: a cast name, then the look — a word of LOOKS or the picture's own `<pose>_<expression>`. */
const LOOK = /^(.+?)\s+(\S+)$/;
const POSE_KEY = /^[a-z0-9]+(?:_[a-z0-9]+)+$/;
const LOOKS: Readonly<Record<string, string>> = { 기본: 'default_neutral', 수인: 'beast_neutral' };
/**
 * Directives the screen never shows (critique 6): `[메모: …]` is a note for the writer or the artist
 * (a picture order, a reminder); `[효과음: …]` and `[음악: …]` are sound cues (통합 할 일 13, spec
 * 2026-12-30-sound-design rules 8-9). They make no line and hold none up, may stand anywhere in the
 * body but inside a choice block (between its `>` rows) and between a `---` and the next script's
 * heading (where the script editor's own reading would part from the game's), and may be empty
 * (`[효과음: ]`, a place kept for a cue to come). A sound cue whose value starts with a sound name,
 * or `[음악: 끄기 …]` (MUSIC_OFF: music off), waits for the line it sounds on (parseBody `cue`,
 * which drops it where its path has none); any other value (empty, other Korean words, a ✎ note)
 * does nothing.
 */
const UNSHOWN: ReadonlySet<string> = new Set(['메모', '효과음', '음악']);

/**
 * A sound's name: its file name in R2 funch/upload/sound/ without the type, lower-case words
 * joined by `_` (the picture rule, distribution.ts ART_NAME). Here, not in core/sound.ts (which
 * takes it from here), because the script editor copies this file and nothing it imports.
 */
export const SOUND_NAME = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

/** The word of `[음악: 끄기]`: the music stops from that line on (ScriptLine `music` ''). */
export const MUSIC_OFF = '끄기';

/**
 * The sound a cue's value names: its first word when that is a sound name (the words after it are a
 * note), else null (empty, Korean words, a ✎ note). The parser reads `[음악: 끄기]` (MUSIC_OFF) before it asks.
 * @example soundKey('sfx_door 문 여는 소리') // 'sfx_door'
 */
export function soundKey(value: string): string | null {
  const first = value.trim().split(/\s+/)[0];
  return SOUND_NAME.test(first) ? first : null;
}

/** The words of `[화면: …]` that are a screen effect (ScriptLine `screen`); any other stays a caption. */
const SCREEN: Readonly<Record<string, 'shake' | 'flash'>> = { 흔들림: 'shake', 번쩍: 'flash' };

/** The header's first `---` line (0-based), or -1. */
function bodyStart(rows: string[]): number {
  return rows.findIndex((r) => r.trim() === '---');
}

/** The 0-based index of the next non-blank row after `i`, or -1. */
function nextFilled(rows: string[], i: number): number {
  for (let j = i + 1; j < rows.length; j++) if (rows[j].trim() !== '') return j;
  return -1;
}

/** The header id of an md, or null. */
function headerId(rows: string[], end: number): string | null {
  for (const r of end < 0 ? [] : rows.slice(0, end)) {
    const m = ID_BULLET.exec(r.trim());
    if (m) return m[1];
  }
  return null;
}

/**
 * The script id of an md (the header's `스크립트 ID` bullet), or null when it has none. Cheap:
 * only the header is read.
 * @example scriptIdOf(md) // 'ch1_intro'
 */
export function scriptIdOf(md: string): string | null {
  const rows = md.split(/\r?\n/);
  return headerId(rows, bodyStart(rows));
}

/**
 * Every script id of an md, in order: the header's id, then the id of each `---` + `## 제목 (`id`)`
 * heading. Cheap: nothing is parsed.
 * @example scriptIdsOf(md) // ['ch1_dispatch', 'ch1_dispatch_after']
 */
export function scriptIdsOf(md: string): string[] {
  const rows = md.split(/\r?\n/);
  const end = bodyStart(rows);
  if (end < 0) return [];
  const ids: string[] = [];
  const first = headerId(rows, end);
  if (first !== null) ids.push(first);
  for (let i = end + 1; i < rows.length; i++) {
    if (rows[i].trim() !== '---') continue;
    const j = nextFilled(rows, i);
    const h = j < 0 ? null : SCRIPT_HEAD.exec(rows[j].trim());
    if (h) ids.push(h[2]);
  }
  return ids;
}

/** A path end waiting for the next line: that line's `goto`, or option `opt` of the choice on it. */
type Pending = { at: number; opt?: number };

/** A block of choices, from its options until it is settled. */
type Frame = {
  /** Index of the line that carries the choices. */
  at: number;
  /** File line of the `> **선택지**` header. */
  row: number;
  options: number;
  /** Option numbers that have a `(N 선택)` branch. */
  seen: Set<number>;
  /** The branch being read (1-based option number), or 0 before the first. */
  cur: number;
  /**
   * Everything waiting for the line where the paths rejoin: a line's `goto` (`at`), or one option of
   * a choice (`at` + `opt`). One list, so "does any path continue" has one answer.
   */
  pending: Pending[];
  /** True once `**(합류)**` has come: the next line is where the paths rejoin. */
  joined: boolean;
  /** True when the current branch ends in a settled inner block, whose paths now belong to this one. */
  hoisted: boolean;
};

/** Reads the effects after ` → ` of one option. */
function readEffects(
  raw: string, cast: Record<string, string>, fail: (what: string) => never,
): { affection?: { char: string; delta: number }; set?: string[] } {
  let affection: { char: string; delta: number } | undefined;
  const set: string[] = [];
  for (const part of raw.split(',').map((p) => p.trim())) {
    const a = AFFECTION.exec(part);
    const f = FLAGS.exec(part);
    if (a) {
      const char = cast[a[1].trim()];
      if (!char) fail(`unknown name '${a[1].trim()}' in a choice effect`);
      if (affection) fail(`a second 호감도 part in one choice (the game holds one): ${part}`);
      affection = { char, delta: Number(`${a[2] === '−' ? '-' : a[2]}${a[3]}`) };
    } else if (f) {
      set.push(...f[1].split(/\s+/));
    } else {
      fail(`a choice effect part after → must read "이름 호감도 ±N" or "플래그 이름…": '${part}'`);
    }
  }
  return { ...(affection ? { affection } : {}), ...(set.length > 0 ? { set } : {}) };
}

/** Parses the body rows [from, to) of one script; `row` of a message is the 1-based file line. */
function parseBody(rows: string[], from: number, to: number, opts: ParseOptions, lastRow: number): ScriptLine[] {
  const { file, cast } = opts;
  const fail = (row: number, what: string): never => { throw new ScriptMdError(file, row, what); };

  const lines: ScriptLine[] = [];
  let bg: string | undefined;
  let directions: string[] = [];
  /** Characters a `[등장: …]` brings on, and a `[퇴장: …]` takes off, at the next line. */
  let entering: string[] = [];
  let exiting: string[] = [];
  /** What `[CG: …]` opens ('' closes) and `[모습: …]` changes at the next line. */
  let cg: string | undefined;
  let looks: { char: string; pose: string }[] = [];
  /** What `[화면: 흔들림|번쩍]` plays at the next line: a caption's place, so it waits as one. */
  let screen: NonNullable<ScriptLine['screen']> = [];
  /**
   * The sound cues waiting for the line they sound on (spec rule 9): outside waiting(), so they
   * hold nothing up and no script is read more strictly for them; `cue` puts them on a line or drops them.
   */
  let music: string | undefined;
  let sfx: string[] = [];
  let pendingRow = 0;
  /** True while a directive waits for the line it belongs to. */
  const waiting = (): boolean => bg !== undefined || cg !== undefined || screen.length > 0
    || directions.length > 0 || entering.length > 0 || exiting.length > 0 || looks.length > 0;
  /**
   * Puts the waiting sound cues on `line` (a later music wins over the line's own, effects add up),
   * or drops them when their path has no line for them (null).
   */
  const cue = (line: ScriptLine | null): void => {
    if (line) {
      if (music !== undefined) line.music = music;
      if (sfx.length > 0) line.sfx = [...(line.sfx ?? []), ...sfx];
    }
    music = undefined;
    sfx = [];
  };
  const stack: Frame[] = [];
  /** File line of the `> **선택지**` header of each line that carries choices. */
  const choiceRows = new Map<number, number>();
  /** The option whose branch starts at the next line. */
  let startOf: { frame: Frame; n: number } | null = null;
  /** True when the current path has ended (a scene end, or a join of paths that all ended). */
  let ended = false;

  /** Adds a line, carrying the pending directives and resolving the gotos waiting for its index. */
  const push = (line: ScriptLine): void => {
    if (bg !== undefined) line.bg = bg;
    if (cg !== undefined) line.cg = cg;
    if (directions.length > 0) line.direction = directions.join(' / ');
    if (screen.length > 0) line.screen = screen;
    if (exiting.length > 0) line.exit = exiting;
    if (entering.length > 0) {
      // in the order the `[등장: …]` names them; a speaker among them keeps his place (M-11), one
      // who is not named there comes on after them
      const speaking = line.portrait ?? [];
      line.portrait = [
        ...entering.map((char) => speaking.find((p) => p.char === char) ?? { char, pos: 'center' as const }),
        ...speaking.filter((p) => !entering.includes(p.char)),
      ];
    }
    for (const { char, pose } of looks) {
      // on the speaker's own entry, else as one more on stage (stageAt keeps the look from here on)
      const on = line.portrait?.find((p) => p.char === char);
      if (on) on.pose = pose;
      else line.portrait = [...(line.portrait ?? []), { char, pos: 'center', pose }];
    }
    bg = undefined;
    cg = undefined;
    directions = [];
    screen = [];
    entering = [];
    exiting = [];
    looks = [];
    cue(line);
    const idx = lines.length;
    lines.push(line);
    const top = stack[stack.length - 1];
    if (startOf) {
      lines[startOf.frame.at].choice![startOf.n - 1].goto = idx;
      startOf = null;
    } else if (top?.joined) {
      for (const e of top.pending) route(e, idx);
      stack.pop();
    } else if (top && top.seen.size === 0) {
      // a block with no branches: every option goes on to this line (the editor's `settle`)
      for (const c of lines[top.at].choice!) c.goto = idx;
      stack.pop();
    }
  };

  /** Points a waiting path end at line `idx`. */
  const route = (e: Pending, idx: number): void => {
    if (e.opt === undefined) lines[e.at].goto = idx;
    else lines[e.at].choice![e.opt].goto = idx;
  };

  /** Moves a joined (or branch-less) inner block's loose ends to its enclosing block. */
  const hoist = (inner: Frame, outer: Frame): void => {
    outer.pending.push(...inner.pending);
    outer.hoisted = true;
    stack.pop();
  };

  /** The block a `(N 선택)` (n given) or `(합류)` belongs to: the innermost one still open. */
  const target = (row: number, n?: number): Frame => {
    for (;;) {
      const top = stack[stack.length - 1];
      const outer = stack[stack.length - 2];
      if (!top) return fail(row, n === undefined ? '(합류) with no choice block before it' : `(${n} 선택) with no choice block before it`);
      if (top.joined) {
        if (!outer) return fail(row, n === undefined ? '(합류) twice' : `(${n} 선택) after (합류)`);
        hoist(top, outer);
      } else if (top.seen.size === 0 && n === undefined && outer) {
        // (합류) after a branch-less inner block: its options go on to the line after the outer join
        top.pending.push(...lines[top.at].choice!.map((_, i): Pending => ({ at: top.at, opt: i })));
        hoist(top, outer);
      } else if (n !== undefined && outer && ended && top.seen.size === top.options && top.pending.length === 0
        && (top.seen.has(n) || n > top.options)) {
        stack.pop(); // every path of the inner block ended: this marker is the outer block's
      } else {
        return top;
      }
    }
  };

  /**
   * Ends the branch being read (closed by the next `(N 선택)` or by `(합류)`): it joins unless it
   * ended. A branch with no line is the editor's default shape: its option goes on to the join.
   */
  const closeBranch = (frame: Frame): void => {
    if (frame.cur === 0) return;
    if (startOf) {
      frame.pending.push({ at: frame.at, opt: frame.cur - 1 });
      startOf = null;
      frame.hoisted = false;
      return;
    }
    if (!frame.hoisted && !ended) frame.pending.push({ at: lines.length - 1 });
    frame.hoisted = false;
  };

  /** A caption directive must reach a line of its own path: it may not wait at a fork. */
  const noPendingBefore = (what: string): void => {
    if (waiting()) fail(pendingRow, `지시문이 다음 줄 없이 ${what} 앞에 있음 (지시문은 같은 길의 줄 앞에 둔다)`);
  };

  for (let i = from; i < to; i++) {
    const row = i + 1;
    const s = rows[i].trim();
    if (s === '') continue;
    if (s.startsWith('#')) fail(row, `a heading in the body (the header holds the title): ${s}`);
    if (/^-\s/.test(s) || s.startsWith('<') || s.startsWith('|') || s.startsWith('```')) {
      fail(row, `a memo line the game cannot show (a line starting with "- ", "<", "|" or a code fence is a note, not story text): ${s}`);
    }

    if (s.startsWith('>')) {
      if (!CHOICE_HEAD.test(s)) fail(row, `a ">" line outside a choice block: ${s}`);
      if (ended) fail(row, 'text after the scene end line');
      noPendingBefore('선택지');
      if (startOf || stack[stack.length - 1]?.joined) fail(row, 'a choice block with no line before it in its branch');
      if (lines.length === 0) fail(row, 'a choice block with no line before it');
      if (lines[lines.length - 1].choice) fail(row, 'two choice blocks on one line');
      cue(lines[lines.length - 1]); // the line that carries the choices
      const options: NonNullable<ScriptLine['choice']> = [];
      while (i + 1 < to && rows[i + 1].trim().startsWith('>')) {
        i++;
        const o = OPTION.exec(rows[i].trim());
        if (!o) { fail(i + 1, `not a choice option ("> N. text"): ${rows[i].trim()}`); continue; }
        if (Number(o[1]) !== options.length + 1) fail(i + 1, `option ${o[1]} out of order, expected ${options.length + 1}`);
        let text = o[2];
        let effects: ReturnType<typeof readEffects> = {};
        const arrow = text.indexOf('→');
        if (arrow >= 0) {
          let after = text.slice(arrow + 1);
          let before = text.slice(0, arrow).trimEnd();
          if (before.endsWith('[') && after.trimEnd().endsWith(']')) { // the older "[→ 이름 호감도 +1]" form
            before = before.slice(0, -1).trimEnd();
            after = after.trimEnd().slice(0, -1);
          }
          effects = readEffects(after, cast, (what) => fail(i + 1, what));
          text = before;
        }
        const q = QUOTED.exec(text.trim());
        const shown = (q ? q[1] : text).trim();
        if (shown === '') fail(i + 1, `a choice option with no text: ${rows[i].trim()}`);
        options.push({ text: shown, goto: -1, ...effects });
      }
      if (options.length === 0) fail(row, 'a choice block with no options');
      lines[lines.length - 1].choice = options;
      choiceRows.set(lines.length - 1, row);
      stack.push({
        at: lines.length - 1, row, options: options.length, seen: new Set(), cur: 0,
        pending: [], joined: false, hoisted: false,
      });
      continue;
    }

    const b = BRANCH.exec(s);
    if (b) {
      const n = Number(b[1]);
      noPendingBefore(`(${n} 선택)`);
      cue(null); // the line before is another path's
      const f = target(row, n);
      if (n < 1 || n > f.options) fail(row, `(${n} 선택) but the choice has ${f.options} options`);
      if (f.seen.has(n)) fail(row, `(${n} 선택) twice`);
      closeBranch(f);
      f.seen.add(n);
      f.cur = n;
      startOf = { frame: f, n };
      ended = false;
      continue;
    }

    if (s === '**(합류)**') {
      noPendingBefore('(합류)');
      cue(null);
      const f = target(row);
      if (f.seen.size === 0) fail(row, '갈래 없는 선택지 뒤 (합류): a choice block with no (N 선택) branches needs no (합류)');
      closeBranch(f);
      for (let n = 1; n <= f.options; n++) if (!f.seen.has(n)) f.pending.push({ at: f.at, opt: n - 1 }); // no branch: goes to the join
      if (f.pending.length === 0) { // every path ended: the script ends here
        stack.pop();
        ended = true;
      } else {
        f.joined = true;
        ended = false;
      }
      continue;
    }

    // a note or a sound cue may stand anywhere, after the scene end too: it makes no line
    const note = DIRECTIVE.exec(s);
    if (note && UNSHOWN.has(note[1].trim())) {
      if (SECOND.test(note[2])) fail(row, `two directives on one line: ${s}`);
      const kind = note[1].trim(), value = note[2].trim();
      if (ended || kind === '메모') continue; // after the end a cue has no line to sound on
      if (kind === '음악' && value.split(/\s+/)[0] === MUSIC_OFF) music = '';
      else if (kind === '음악') music = soundKey(value) ?? music;
      else { const key = soundKey(value); if (key !== null) sfx.push(key); }
      continue;
    }

    if (ended) fail(row, 'text after the scene end line');

    if (s.startsWith('[')) {
      // an end marker is "[장면 끝…]" or "[→ …]"; any other colon-less [..] is a typo
      if (s.startsWith('[장면 끝') || /^\[\s*→/.test(s)) {
        if (!s.endsWith(']')) fail(row, `a directive must read [name: text]: ${s}`);
        if (lines.length === 0 || waiting()) fail(row, 'the scene end with no line before it');
        if (startOf) fail(row, `branch (${startOf.n} 선택) has no line`);
        const top = stack[stack.length - 1];
        if (top?.joined) {
          const loose = top.pending.find((e) => e.opt !== undefined);
          if (loose) fail(row, `the scene ends where option ${loose.opt! + 1} of the choice at line ${choiceRows.get(loose.at)} would rejoin`);
          for (const e of top.pending) lines[e.at].end = true;
          stack.pop();
          // one path reached the (합류) (the others ended before it): its end line; several: no one line to sound on
          cue(top.pending.length === 1 ? lines[top.pending[0].at] : null);
        } else if (top && top.seen.size === 0) {
          fail(row, `the scene ends right after the choice block of line ${top.row}, which has nothing after it`);
        } else {
          lines[lines.length - 1].end = true;
          cue(lines[lines.length - 1]);
        }
        ended = true;
        continue;
      }
      const d = DIRECTIVE.exec(s);
      if (!d) { fail(row, `a directive must read [name: text]: ${s}`); continue; }
      const [, name, value] = d;
      if (!waiting()) pendingRow = row;
      if (value.trim() === '') fail(row, `a directive with no text: ${s}`);
      if (SECOND.test(value)) fail(row, `two directives on one line: ${s}`);
      if (name.trim() === '시스템') push({ text: value.trim() }); // a system notice is always a line of its own
      else if (name.trim() === '배경') bg = value.trim();
      else if (name.trim() === '등장' || name.trim() === '퇴장') {
        // stage cast: names (or 모두 for 퇴장) split by commas; each a cast name or alias
        const names = value.split(/[,，·]/).map((n) => n.trim()).filter((n) => n !== '');
        for (const n of names) {
          if (name.trim() === '퇴장' && (n === '모두' || n === '전원')) { exiting.push('*'); continue; }
          const char = cast[n];
          if (!char) fail(row, `unknown name '${n}' in [${name.trim()}: …] (a cast name or alias)`);
          (name.trim() === '등장' ? entering : exiting).push(char);
        }
      }
      else if (name.trim() === 'CG') {
        if (value.trim() !== CG_CLOSE && !CG_KEY.test(value.trim())) fail(row, `[CG: …] takes a picture key (cg_…) or ${CG_CLOSE}: '${value.trim()}'`);
        cg = value.trim() === CG_CLOSE ? '' : value.trim();
      }
      else if (name.trim() === '모습') {
        for (const part of value.split(/[,，]/).map((n) => n.trim()).filter((n) => n !== '')) {
          const m = LOOK.exec(part);
          if (!m) { fail(row, `[모습: …] takes a name and a look: '${part}'`); continue; }
          const char = cast[m[1].trim()], pose = LOOKS[m[2]] ?? (POSE_KEY.test(m[2]) ? m[2] : undefined);
          if (!char) fail(row, `unknown name '${m[1].trim()}' in [모습: …] (a cast name or alias)`);
          if (pose === undefined) { fail(row, `unknown look '${m[2]}' in [모습: …] (${Object.keys(LOOKS).join(', ')}, or <pose>_<expression>)`); continue; }
          looks.push({ char, pose });
        }
      }
      else if (name.trim() === '연출') directions.push(value.trim());
      else if (name.trim() === '화면' && Object.hasOwn(SCREEN, value.trim())) {
        const fx = SCREEN[value.trim()];
        if (!screen.includes(fx)) screen.push(fx);
      }
      else directions.push(`${name.trim()}: ${value.trim()}`);
      continue;
    }

    const sp = SPEAKER.exec(s);
    if (sp) {
      const label = sp[1].trim();
      if (sp[2].trim() === '') fail(row, `a speaker line with no text: ${s}`);
      const line: ScriptLine = { speaker: label, text: sp[2].trim() };
      if (cast[label]) line.portrait = [{ char: cast[label], pos: 'center' }];
      push(line);
      continue;
    }
    const q = QUOTED.exec(s);
    if (q) {
      if (q[1].trim() === '') fail(row, `a quoted line with no text: ${s}`);
      push({ speaker: '{{user}}', text: q[1].trim() });
      continue;
    }
    if (s.includes('**')) fail(row, `a "**" in a narration line (a speaker line reads "**이름:** 대사"): ${s}`);
    push({ text: s });
  }

  // the end of the script: every block must be settled
  if (startOf) fail(lastRow, `branch (${startOf.n} 선택) has no line`);
  while (stack.length > 0) {
    const f = stack[stack.length - 1];
    if (f.joined) {
      if (f.pending.length > 0) fail(lastRow, `the (합류) of the choice at line ${f.row} has no line after it`);
    } else if (f.seen.size === 0) {
      fail(lastRow, `the choice block of line ${f.row} has nothing after it`);
    } else if (!ended || f.pending.length > 0) {
      const loose = f.pending.find((e) => e.opt !== undefined);
      if (loose) fail(lastRow, `option ${loose.opt! + 1} of the choice at line ${choiceRows.get(loose.at)} has nowhere to go (no (${loose.opt! + 1} 선택) branch, and the (합류) of an inner block was passed on)`);
      fail(lastRow, `the choice block of line ${f.row} has no (합류)`);
    } else {
      for (let n = 1; n <= f.options; n++) if (!f.seen.has(n)) fail(lastRow, `option ${n} of the choice at line ${f.row} has no (${n} 선택) branch`);
    }
    stack.pop();
  }
  if (waiting()) fail(pendingRow, 'a directive with no line after it');
  // safety net: no option may leave the parser unrouted
  lines.forEach((l, k) => l.choice?.forEach((c, n) => {
    if (c.goto < 0) fail(choiceRows.get(k) ?? lastRow, `option ${n + 1} of this choice has nowhere to go`);
  }));
  return lines;
}

/**
 * Parses every script of an md, in order: the header's script, then each `---` followed by a
 * `## 제목 (`id`)` heading. Throws ScriptMdError (`<file>:<line>: <what>`) on a typo.
 * @example parseScriptsMd(md, { file: 'ch1.md', cast: { 태호: 'taeho' } }).map((s) => s.id)
 */
export function parseScriptsMd(md: string, opts: ParseOptions): ParsedScript[] {
  const { file } = opts;
  const rows = md.split(/\r?\n/);
  const fail = (row: number, what: string): never => { throw new ScriptMdError(file, row, what); };

  const end = bodyStart(rows);
  if (end < 0) return fail(rows.length, 'no `---` line closing the header');
  const id = headerId(rows, end);
  if (id === null) return fail(end + 1, 'the header has no `스크립트 ID` bullet with the id in backticks');
  const heading = rows.slice(0, end).find((r) => r.startsWith('#')) ?? '';
  const named = /「(.+?)」/.exec(heading)?.[1]?.trim();
  const title = named ?? heading.replace(/^#+\s*/, '').trim();

  // cut the body at every `---` + `## 제목 (`id`)`
  const segs: { id: string; title: string; shown?: string; from: number; to: number }[] = [
    { id, title, ...(named ? { shown: named } : {}), from: end + 1, to: rows.length },
  ];
  for (let i = end + 1; i < rows.length; i++) {
    const s = rows[i].trim();
    if (s === '---') {
      const j = nextFilled(rows, i);
      if (j < 0 || !rows[j].trim().startsWith('## ')) fail(i + 1, 'a `---` line in the body (a further script starts with `---` and a `## 제목 (`id`)` heading)');
      const h = SCRIPT_HEAD.exec(rows[j].trim());
      if (!h) fail(j + 1, `a script heading without its id in backticks, "## 제목 (\`id\`)": ${rows[j].trim()}`);
      segs[segs.length - 1].to = i;
      const shown = h![1].replace(/[「」]/g, '').trim();
      segs.push({ id: h![2], title: h![1], ...(shown ? { shown } : {}), from: j + 1, to: rows.length });
      i = j;
    } else if (s.startsWith('## ')) {
      fail(i + 1, `a heading in the body without a \`---\` line before it: ${s}`);
    }
  }

  const seen = new Set<string>();
  return segs.map((seg, k) => {
    if (seen.has(seg.id)) fail(seg.from, `script id '${seg.id}' used twice in this file`);
    seen.add(seg.id);
    const lines = parseBody(rows, seg.from, seg.to, opts, k + 1 < segs.length ? seg.to : rows.length);
    if (lines.length === 0) fail(seg.from, 'the script has no lines');
    return { id: seg.id, title: seg.title, ...(seg.shown !== undefined ? { shown: seg.shown } : {}), lines };
  });
}

/**
 * Parses the first script of an md (see parseScriptsMd for all of them).
 * @example const { id, lines } = parseScriptMd(md, { file: 'ch1.md', cast: { 태호: 'taeho' } });
 */
export function parseScriptMd(md: string, opts: ParseOptions): ParsedScript {
  return parseScriptsMd(md, opts)[0];
}
