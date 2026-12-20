// The script document model (spec §3). One Item per md line (a choice block spans several).
// Every item remembers how many blank lines stood before it (`gap`) so that writing the model
// back gives the original text byte for byte (serialize(parse(md)) === md).

/** Fields every item has: a runtime id (never written to md) and the blank lines before it. */
export type Base = { id: string; gap: number };

/** `**화자:** 대사` */
export type Speech = Base & { kind: 'speech'; speaker: string; text: string };
/** A line wholly in quotes: the player's (담당관, {{user}}) own words. `open`/`close` keep the quote marks used. */
export type Player = Base & { kind: 'player'; text: string; open: string; close: string };
/** Any other plain line: first-person narration. */
export type Narration = Base & { kind: 'narration'; text: string };
/** `[tag: text]`, e.g. `[배경: …]`, `[연출: …]`, `[시스템: …]`. */
export type Direction = Base & { kind: 'direction'; tag: string; text: string };
/** `[text]` without a tag, e.g. `[장면 끝 → …]`, `[→ 토벌 ①]`. */
export type Flow = Base & { kind: 'flow'; text: string };
/** A line kept verbatim that the format does not cover (headings, quotes, tables, `---`). */
export type Memo = Base & { kind: 'memo'; raw: string };

/** One option of a choice. `effects` is the raw text after ` → ` (null when there is no arrow).
 * `branch` is null when the md has no `**(N 선택)**` section for it; `markerGap` = blank lines before that marker. */
export type ChoiceOption = { id: string; text: string; effects: string | null; markerGap: number; branch: Item[] | null };

/** `> **선택지…**` + numbered options, their branches, and an optional `**(합류)**` (join). */
export type Choice = Base & { kind: 'choice'; title: string; options: ChoiceOption[]; join: boolean; joinGap: number };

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

/** True for the item kinds that hold a line of text (speech, player, narration). */
export function isTextLine(i: Item): i is Speech | Player | Narration {
  return i.kind === 'speech' || i.kind === 'player' || i.kind === 'narration';
}
