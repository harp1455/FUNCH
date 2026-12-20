// Test helpers that walk game ScriptLine[] the way the game's story screen does.
import type { ScriptLine } from '../../../src/vendor/game/types';

/** The lines after line i: a choice's targets, nothing after an end, the line's goto, or the next line. */
function after(lines: ScriptLine[], i: number): number[] {
  const l = lines[i];
  if (l.choice) return l.choice.map(c => c.goto);
  if (l.end) return [];
  return [l.goto ?? i + 1];
}

/**
 * Null when every path from line 0 reaches an end, else what is wrong. A line already finished is
 * fine to meet again (paths join); meeting a line still on the current path is a loop (review T-01).
 * @example expect(pathProblem(lines)).toBeNull()
 */
export function pathProblem(lines: ScriptLine[]): string | null {
  const state = new Map<number, 'open' | 'done'>();
  const visit = (i: number, from: number): string | null => {
    if (!Number.isInteger(i) || i < 0 || i >= lines.length) {
      return from >= 0 && !lines[from].choice && lines[from].goto === undefined ? `line ${from} falls off the end without end` : `line ${from} goes to ${i}, out of range`;
    }
    const st = state.get(i);
    if (st === 'open') return `line ${from} loops back to line ${i}`;
    if (st === 'done') return null;
    if (lines[i].choice && lines[i].end) return `line ${i} has choices and end`;
    state.set(i, 'open');
    for (const j of after(lines, i)) {
      const r = visit(j, i);
      if (r) return r;
    }
    state.set(i, 'done');
    return null;
  };
  return visit(0, -1);
}

/** Reads one path: follows goto and the given picks (0 when they run out); returns the texts read. */
export function readPath(lines: ScriptLine[], picks: number[]): string[] {
  const out: string[] = [];
  let i = 0;
  for (let guard = 0; guard < 10_000; guard++) {
    const l = lines[i];
    if (!l) return out;
    out.push(l.text);
    if (l.choice) { i = l.choice[picks.shift() ?? 0].goto; continue; }
    if (l.end) return out;
    i = l.goto ?? i + 1;
  }
  throw new Error('loop');
}
