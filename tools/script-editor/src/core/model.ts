// The script document model (spec §3). One Item per md line (a choice block spans several).
// Every item remembers how many blank lines stood before it (`gap`) so that writing the model
// back gives the original text byte for byte (serialize(parse(md)) === md).

/** Fields every item has: a runtime id (never written to md) and the blank lines before it.
 * `pad` = spaces written before and after the line, which the game ignores (it trims every line);
 * kept so the text comes back as written. */
export type Base = { id: string; gap: number; pad?: [string, string] };

/** `**화자:** 대사`. `sep` keeps the spaces after `:**` when they are not one space (the game takes any). */
export type Speech = Base & { kind: 'speech'; speaker: string; text: string; sep?: string };
/** A line wholly in quotes: the player's (담당관, {{user}}) own words. `open`/`close` keep the quote marks used. */
export type Player = Base & { kind: 'player'; text: string; open: string; close: string };
/** Any other plain line: first-person narration. */
export type Narration = Base & { kind: 'narration'; text: string };
/** `[tag: text]`, e.g. `[배경: …]`, `[연출: …]`, `[시스템: …]`. `sep` keeps an unusual separator
 * as written (`:` with no space, a full-width `：`); absent means `: `. */
export type Direction = Base & { kind: 'direction'; tag: string; text: string; sep?: string };
/** `[text]` without a tag: an end marker (`[장면 끝 → …]`, `[→ 토벌 ①]`, see isEndMarker) or a bracket line the game cannot read. */
export type Flow = Base & { kind: 'flow'; text: string };
/** A line kept verbatim that the format does not cover (headings, quotes, tables, `---`, a line of only spaces). */
export type Memo = Base & { kind: 'memo'; raw: string };

/** One option of a choice. `effects` is the raw text after the arrow (null when there is no arrow).
 * `branch` is null when the md has no `**(N 선택)**` section for it; `markerGap` = blank lines before that marker.
 * Kept only when the md differs from the usual, so the text comes back as written: `num` = the number
 * written before the option when it is not its position (the game refuses that, and the game check says
 * so), `arrow` = the arrow with its spaces when it is not ` → `. `raw` / `markerRaw` = the option line and its
 * `**(N 선택)**` line as written when they differ from the usual spelling (`>4. 라`, `> 01. 가`,
 * `**(2선택)**`, trailing spaces): written back as they were while they still say the same thing. */
export type ChoiceOption = {
  id: string; text: string; effects: string | null; markerGap: number; branch: Item[] | null;
  num?: number; arrow?: string; raw?: string; markerRaw?: string;
};

/** `> **선택지…**` + numbered options, their branches, and an optional `**(합류)**` (join).
 * `order` = option indices in the order their branches are written, kept only when it is not 1, 2, 3.
 * `headRaw` / `joinRaw` = those two lines as written when spelled unusually (see ChoiceOption). */
export type Choice = Base & {
  kind: 'choice'; title: string; options: ChoiceOption[]; join: boolean; joinGap: number; order?: number[];
  headRaw?: string; joinRaw?: string;
};

export type Item = Speech | Player | Narration | Direction | Flow | Memo | Choice;
export type ItemKind = Item['kind'];

/** One script. The first one has no heading (its id comes from the file header); later ones start at `## name (\`id\`)`. */
export type Script = { heading: string | null; headingGap: number; scriptId: string | null; items: Item[] };

/** A whole md file. `header` = raw lines before the first script (title, meta bullets, the first `---`).
 * `trail` = blank lines at the end, `eol` = whether the file ends with a newline. */
export type ScriptDoc = { header: string[]; title: string; scripts: Script[]; trail: number; eol: boolean };

let seq = 0;
const prefix = Math.random().toString(36).slice(2, 7);

/** A runtime id, unique within this page load. Not saved anywhere. */
export function newId(): string {
  seq += 1;
  return `${prefix}${seq.toString(36)}`;
}

/** True for a `[…]` line text that ends a path, as the game reads it: `장면 끝…` or `→ …`. */
export function isEndMarker(flowText: string): boolean {
  return flowText.startsWith('장면 끝') || /^\s*→/.test(flowText);
}

/** True for the item kinds that hold a line of text (speech, player, narration). */
export function isTextLine(i: Item): i is Speech | Player | Narration {
  return i.kind === 'speech' || i.kind === 'player' || i.kind === 'narration';
}
