import { newId, type Choice, type Item, type Script, type ScriptDoc } from './model';

// Line patterns, tried in this order (spec §3, tools/script-editor/FORMAT.md).
const RE_HEADING = /^## /;
const RE_CHOICE = /^> \*\*(선택지.*)\*\*$/;
const RE_OPTION = /^> (\d+)\. (.*)$/;
const RE_MARKER = /^\*\*\((\d+) 선택\)\*\*$/;
const RE_JOIN = /^\*\*\(합류\)\*\*$/;
const RE_SPEECH = /^\*\*([^*]+?):\*\* (.*)$/;
const RE_PLAYER = /^(["“])(.*)(["”])$/;
const RE_DIRECTION = /^\[([^:\]]{1,12}): (.*)\]$/;
const RE_FLOW = /^\[(.*)\]$/;
const RE_MEMO = /^(#|>|-|\||`{3}|\*\*|<)/;
const RE_ID = /`([A-Za-z0-9_]+)`/;
const ARROW = ' → ';

/** A line that can only be script content, never part of a file header. */
function isContent(line: string): boolean {
  return [RE_CHOICE, RE_MARKER, RE_JOIN, RE_SPEECH, RE_PLAYER, RE_FLOW].some(re => re.test(line));
}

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
    if (f && f.active === null) f.after += 1;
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
    let m: RegExpExecArray | null;

    if (options && (m = RE_OPTION.exec(line))) {
      const body = m[2];
      const at = body.indexOf(ARROW);
      options.options.push({
        id: newId(),
        text: at >= 0 ? body.slice(0, at) : body,
        effects: at >= 0 ? body.slice(at + ARROW.length) : null,
        markerGap: 0,
        branch: null,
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
    if ((m = RE_CHOICE.exec(line))) {
      settle(true);
      const choice: Choice = { id: newId(), gap: g, kind: 'choice', title: m[1], options: [], join: false, joinGap: 0 };
      const home = current();
      home.push(choice);
      const f = top();
      if (f && f.active === null) f.after += 1;
      stack.push({ choice, active: null, home, after: 0 });
      options = choice;
      continue;
    }
    if ((m = RE_MARKER.exec(line))) {
      settle(false);
      const f = top();
      const n = Number(m[1]) - 1;
      const opt = f?.choice.options[n];
      if (f && opt && opt.branch === null) {
        opt.branch = [];
        opt.markerGap = g;
        f.active = n;
        continue;
      }
    } else if (RE_JOIN.test(line)) {
      settle(true);
      const f = stack.pop();
      if (f) {
        f.choice.join = true;
        f.choice.joinGap = g;
        continue;
      }
    }

    add(lineItem(line, g));
  }

  return { header, title, scripts, trail: gap, eol };
}

function lineItem(line: string, gap: number): Item {
  const id = newId();
  let m: RegExpExecArray | null;
  if ((m = RE_SPEECH.exec(line))) return { id, gap, kind: 'speech', speaker: m[1], text: m[2] };
  if ((m = RE_PLAYER.exec(line)) && m[2].length > 0) return { id, gap, kind: 'player', open: m[1], text: m[2], close: m[3] };
  if ((m = RE_DIRECTION.exec(line))) return { id, gap, kind: 'direction', tag: m[1], text: m[2] };
  if ((m = RE_FLOW.exec(line))) return { id, gap, kind: 'flow', text: m[1] };
  if (RE_MEMO.test(line)) return { id, gap, kind: 'memo', raw: line };
  return { id, gap, kind: 'narration', text: line };
}
