import { isEndMarker, newId, type Choice, type Item, type Script, type ScriptDoc } from './model';
import { ARROW, headLine, isJoin, markerLine, optionLine, readHead, readMarker, readOption } from './tokens';

// Line patterns, tried in this order (spec §3, tools/script-editor/FORMAT.md). Like the game, a line
// is read with the spaces around it trimmed; the spaces are kept on the item to write it back.
const RE_HEADING = /^## /;
// as the game reads them (src/vendor/game/scriptMd.ts SPEAKER, DIRECTIVE): any spaces after `:**`;
// any tag, `:` or `：`, any spaces
const RE_SPEECH = /^\*\*([^*]+?):\*\*(\s*)(.*)$/;
const RE_PLAYER = /^(["“])(.*)(["”])$/;
const RE_DIRECTION = /^\[([^:：\]]+)([:：]\s*)(.*)\]$/;
const RE_FLOW = /^\[(.*)\]$/;
const RE_MEMO = /^(#|>|-|\||`{3}|\*\*|<)/;
const RE_ID = /`([A-Za-z0-9_]+)`/;

/** A line that can only be script content, never part of a file header. */
function isContent(line: string): boolean {
  const t = line.trim();
  return readHead(t) !== null || readMarker(t) !== null || isJoin(t) || [RE_SPEECH, RE_PLAYER, RE_FLOW].some(re => re.test(t));
}

/** A line of only spaces: blank to the game, kept as a memo so its spaces come back. */
const isBlankMemo = (it: Item) => it.kind === 'memo' && it.raw.trim() === '';

/** Splits the leading header off: up to and including the first `---` when no script line comes
 * before it, else the leading run of `#` / `- ` lines (trailing blanks stay with the first item). */
function splitHeader(lines: string[]): number {
  const rule = lines.indexOf('---');
  if (rule >= 0 && !lines.slice(0, rule).some(isContent)) return rule + 1;
  let end = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l === '') continue;
    if (/^# /.test(l) || /^\s*- /.test(l)) end = i + 1;
    else break;
  }
  return end;
}

type Frame = { choice: Choice; active: number | null; home: Item[]; after: number };

/**
 * Reads an md script file into the document model. Never drops a line: anything the format
 * does not cover is kept as a memo (or narration) item, so serialize() gives the text back.
 * Branch markers `**(N 선택)**` and `**(합류)**` attach to the innermost open choice.
 * @example const doc = parse(md); doc.scripts[0].scriptId // 'ch1_intro'
 */
export function parse(text: string): ScriptDoc {
  const src = text.replace(/\r\n?/g, '\n');
  const eol = src.endsWith('\n');
  const lines = src.split('\n');
  if (eol) lines.pop();

  const headerEnd = splitHeader(lines);
  const header = lines.slice(0, headerEnd);
  const title = header.find(l => /^# /.test(l))?.slice(2).trim() ?? '';
  const idLine = header.find(l => l.includes('ID') && RE_ID.test(l));
  const first: Script = { heading: null, headingGap: 0, scriptId: idLine ? RE_ID.exec(idLine)![1] : null, items: [] };
  const scripts: Script[] = [first];

  let script = first;
  let stack: Frame[] = [];
  let gap = 0;
  let options: Choice | null = null; // the choice whose option lines are being read

  const top = () => stack[stack.length - 1];
  const current = (): Item[] => {
    const f = top();
    if (!f) return script.items;
    return f.active === null ? f.home : f.choice.options[f.active].branch!;
  };
  // Drops choices that never got a branch marker and already have lines after them.
  const settle = (strict: boolean) => {
    while (stack.length && top().active === null && (strict || top().after > 0)) stack.pop();
  };
  const add = (item: Item) => {
    current().push(item);
    const f = top();
    if (f && f.active === null && !isBlankMemo(item)) f.after += 1;
  };

  for (let i = headerEnd; i < lines.length; i++) {
    const line = lines[i];
    if (line === '') {
      gap += 1;
      options = null;
      continue;
    }
    const g = gap;
    gap = 0;

    const o = options && readOption(line);
    if (options && o) {
      const pos = options.options.length + 1;
      options.options.push({
        id: newId(), text: o.text, effects: o.effects, markerGap: 0, branch: null,
        ...(o.num !== pos ? { num: o.num } : {}),
        ...(o.effects !== null && o.arrow !== ARROW ? { arrow: o.arrow } : {}),
        ...(optionLine(o.num, o.text, o.effects, o.arrow) !== line ? { raw: line } : {}),
      });
      continue;
    }
    options = null;

    if (RE_HEADING.test(line)) {
      script = { heading: line, headingGap: g, scriptId: RE_ID.exec(line)?.[1] ?? null, items: [] };
      scripts.push(script);
      stack = [];
      continue;
    }
    const title = readHead(line);
    if (title !== null) {
      settle(true);
      const choice: Choice = {
        id: newId(), gap: g, kind: 'choice', title, options: [], join: false, joinGap: 0,
        ...(headLine(title) !== line ? { headRaw: line } : {}),
      };
      const home = current();
      home.push(choice);
      const f = top();
      if (f && f.active === null) f.after += 1;
      stack.push({ choice, active: null, home, after: 0 });
      options = choice;
      continue;
    }
    const num = readMarker(line);
    if (num !== null) {
      // an inner choice whose every path has ended hands the marker to the choice around it (as the game does)
      for (;;) {
        settle(false);
        if (stack.length >= 2 && innerDone(top().choice, num)) stack.pop();
        else break;
      }
      const f = top();
      const n = f ? f.choice.options.findIndex((o, k) => (o.num ?? k + 1) === num && o.branch === null) : -1;
      const opt = f?.choice.options[n];
      if (f && opt) {
        opt.branch = [];
        opt.markerGap = g;
        if (markerLine(num) !== line) opt.markerRaw = line;
        f.active = n;
        // the order the branches are written in: kept only when it is not ascending
        const before = f.choice.order ?? f.choice.options.map((_, k) => k).filter(k => k !== n && f.choice.options[k].branch !== null);
        const order = [...before, n];
        if (order.some((k, j) => j > 0 && k < order[j - 1])) f.choice.order = order;
        else delete f.choice.order;
        continue;
      }
    } else if (isJoin(line)) {
      settle(true);
      const f = stack.pop();
      if (f) {
        f.choice.join = true;
        f.choice.joinGap = g;
        if (line !== '**(합류)**') f.choice.joinRaw = line;
        continue;
      }
    }

    add(lineItem(line, g));
  }

  return { header, title, scripts, trail: gap, eol };
}

/** The cues the game passes over after an end, since they show nothing (its UNSHOWN). */
const AFTER_END = new Set(['메모', '효과음', '음악']);

/** A row the game passes over after an end: a blank line, or a `[메모]` `[효과음]` `[음악]` cue. */
export function passedAfterEnd(it: Item): boolean {
  return isBlankMemo(it) || (it.kind === 'direction' && AFTER_END.has(it.tag.trim()));
}

/** True when every path through `items` has ended: it ends (past the rows passedAfterEnd) in an end
 * marker, or in a choice whose options all have branches that end; with or without a join, as the
 * game takes a (합류) that no path reaches for the end. */
export function endsAll(items: Item[]): boolean {
  let k = items.length - 1;
  while (k >= 0 && passedAfterEnd(items[k])) k--;
  const last = items[k];
  if (!last) return false;
  if (last.kind === 'flow') return isEndMarker(last.text);
  if (last.kind === 'choice') return last.options.every(o => o.branch !== null && endsAll(o.branch));
  return false;
}

/** The game's rule for a `(N 선택)` after an inner choice: when every option of the inner choice has a
 * branch and every path ended, a marker it has already seen (or has no option for) is the outer one's. */
function innerDone(c: Choice, num: number): boolean {
  if (!c.options.every(o => o.branch !== null && endsAll(o.branch))) return false;
  return num > c.options.length || c.options.some((o, k) => (o.num ?? k + 1) === num);
}

function lineItem(line: string, gap: number): Item {
  const t = line.trim();
  if (t === '' || RE_MEMO.test(t) && !RE_SPEECH.test(t)) return { id: newId(), gap, kind: 'memo', raw: line };
  const lead = line.slice(0, line.length - line.trimStart().length);
  const trail = line.slice(line.trimEnd().length);
  const b = { id: newId(), gap, ...(lead || trail ? { pad: [lead, trail] as [string, string] } : {}) };
  let m: RegExpExecArray | null;
  if ((m = RE_SPEECH.exec(t))) return { ...b, kind: 'speech', speaker: m[1], text: m[3], ...(m[2] !== ' ' ? { sep: m[2] } : {}) };
  if ((m = RE_PLAYER.exec(t)) && m[2].length > 0) return { ...b, kind: 'player', open: m[1], text: m[2], close: m[3] };
  if ((m = RE_FLOW.exec(t)) && isEndMarker(m[1])) return { ...b, kind: 'flow', text: m[1] };
  if ((m = RE_DIRECTION.exec(t))) return { ...b, kind: 'direction', tag: m[1], text: m[3], ...(m[2] !== ': ' ? { sep: m[2] } : {}) };
  if ((m = RE_FLOW.exec(t))) return { ...b, kind: 'flow', text: m[1] };
  return { ...b, kind: 'narration', text: t };
}
