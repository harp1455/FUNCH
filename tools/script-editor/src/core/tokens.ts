// The lines that shape a choice, read the way the game reads them (src/vendor/game/scriptMd.ts:
// CHOICE_HEAD, OPTION, BRANCH and `**(합류)**`, each tested on the line with its spaces trimmed),
// and their usual spelling. The parser and the writer share these, so a line the game takes as a
// branch marker is a branch marker in the editor too, however it is spaced (review M-08, M-09).

/** The usual arrow before an option's effects. */
export const ARROW = ' → ';
/** The arrow before an option's effects with the spaces around it, as the game finds it (the first →). */
const RE_ARROW = /\s*→\s*/;
const RE_HEAD = /^>\s*\*\*(선택지[^*]*)\*\*$/;
const RE_OPTION = /^>\s*(\d+)\.\s*(.*)$/;
const RE_MARKER = /^\*\*\((\d+)\s*선택\)\*\*$/;
const JOIN = '**(합류)**';

/** The title of a choice head line (`> **선택지**` → `선택지`), or null. */
export function readHead(line: string): string | null {
  return RE_HEAD.exec(line.trim())?.[1] ?? null;
}

export type OptionLine = { num: number; text: string; effects: string | null; arrow: string };

/** An option line (`> 1. 문장 → 효과`, also `>1.문장`): its number, text, effects and arrow, or null. */
export function readOption(line: string): OptionLine | null {
  const m = RE_OPTION.exec(line.trim());
  if (!m) return null;
  const body = m[2];
  const a = RE_ARROW.exec(body);
  return {
    num: Number(m[1]),
    text: a ? body.slice(0, a.index) : body,
    effects: a ? body.slice(a.index + a[0].length) : null,
    arrow: a ? a[0] : ARROW,
  };
}

/** The option number of a branch marker (`**(2 선택)**`, also `**(2선택)**`, `**(02 선택)**`), or null. */
export function readMarker(line: string): number | null {
  const m = RE_MARKER.exec(line.trim());
  return m ? Number(m[1]) : null;
}

/** True for the join line `**(합류)**`, spaces around it allowed. */
export function isJoin(line: string): boolean {
  return line.trim() === JOIN;
}

export const headLine = (title: string): string => `> **${title}**`;
export const optionLine = (num: number, text: string, effects: string | null, arrow = ARROW): string =>
  `> ${num}. ${text}${effects !== null ? `${arrow}${effects}` : ''}`;
export const markerLine = (num: number): string => `**(${num} 선택)**`;
export const joinLine = (): string => JOIN;

/** A line's usual spelling, or null when it is not that kind of line. */
export const respell = {
  head: (l: string) => { const t = readHead(l); return t === null ? null : headLine(t); },
  option: (l: string) => { const o = readOption(l); return o && optionLine(o.num, o.text, o.effects, o.arrow); },
  marker: (l: string) => { const n = readMarker(l); return n === null ? null : markerLine(n); },
  join: (l: string) => (isJoin(l) ? JOIN : null),
};

/**
 * The line to write: `raw` (as it was read) while it still says what `usual` says, else `usual`.
 * So `**(01 선택)**` stays as written until the option's number changes.
 * @example asWritten('**(2선택)**', markerLine(2), respell.marker) // '**(2선택)**'
 */
export function asWritten(raw: string | undefined, usual: string, re: (l: string) => string | null): string {
  return raw !== undefined && re(raw) === usual ? raw : usual;
}
