// Line pools (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §1, §3): scripts that
// are not scenes but lists of alternatives, one of which is shown at random — the greeting when the
// game opens, a character's word when tapped in the lobby, his reaction to a care action, the
// narration of a calmed overheat. They are md scripts like any other (design/narrative/scripts/
// lines-<char>.md), so the script editor edits them; each line of the pool is one alternative.
//   greet_<char>          greeting (접속 인사), ~20 lines
//   heat_<char>           greeting and lobby word while he is overheated (과열)
//   care_<action>_<char>  reaction to a care action (data/care_actions.json ids)
//   calm_<char>           과열 진정 with no new scene to play (the scene is passed)
// A line that still carries the frame mark ✎ (a slot of a frame not yet written, frameMarks.ts) is
// never drawn: a pool is a list of alternatives, so a frame's slot would show at random beside the
// written lines. Pure: no Phaser.
import { CARE_ACTIONS, isOverheated } from './care';
import { FRAME_MARK } from './frameMarks';
import type { Progress } from './progress';
import type { Tuning } from './tuning';
import type { ContentPack, ScriptLine } from './types';

/** Pool ids by use. */
export const poolId = {
  greet: (char: string): string => `greet_${char}`,
  heat: (char: string): string => `heat_${char}`,
  care: (action: string, char: string): string => `care_${action}_${char}`,
  calm: (char: string): string => `calm_${char}`,
};

/**
 * Every pool id the game may look up for these characters: greet, heat and calm, and one care pool
 * per care action. The pack loader reads md scripts with these ids even though no scene names them.
 * @example poolIds(['taeho']) // ['greet_taeho', 'heat_taeho', 'calm_taeho', 'care_talk_taeho', …]
 */
export function poolIds(chars: Iterable<string>): string[] {
  const out: string[] = [];
  for (const c of chars) out.push(poolId.greet(c), poolId.heat(c), poolId.calm(c), ...CARE_ACTIONS.map((a) => poolId.care(a.id, c)));
  return out;
}

/** True when a line still holds the frame mark ✎ in what it would show: its text, speaker or caption. */
function unwritten(l: ScriptLine): boolean {
  return [l.text, l.speaker, l.direction].some((s) => s !== undefined && s.includes(FRAME_MARK));
}

/**
 * The usable lines of pool `id`: those with text, no choices and no frame mark ✎ (none when the
 * pack lacks it, or when every line is still a frame slot).
 * @example linePool(pack, poolId.greet('taeho')) // the written greetings, ✎ slots left out
 */
export function linePool(pack: ContentPack, id: string): ScriptLine[] {
  return (pack.scripts[id] ?? []).filter((l) => l.text.trim() !== '' && !(l.choice && l.choice.length > 0) && !unwritten(l));
}

/**
 * One line of pool `id`, drawn with `rng`, or null for an empty or missing pool.
 * @example pickLine(pack, poolId.care('talk', 'taeho'), rng)
 */
export function pickLine(pack: ContentPack, id: string, rng: () => number): ScriptLine | null {
  const pool = linePool(pack, id);
  return pool.length === 0 ? null : pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
}

/**
 * The character's word for the greeting or a tap in the lobby: from his heat pool while he is
 * overheated (when he has one), else from his greeting pool. Null when neither has a line.
 */
export function wordOf(pack: ContentPack, p: Progress, char: string, tuning: Pick<Tuning, 'overheatAt'>, rng: () => number): ScriptLine | null {
  if (isOverheated(p, char, tuning)) {
    const heat = pickLine(pack, poolId.heat(char), rng);
    if (heat) return heat;
  }
  return pickLine(pack, poolId.greet(char), rng);
}

/**
 * Who greets when the game opens: a roster character (one the pack knows, with a greeting pool),
 * drawn with `rng`; null when nobody has one (the title then goes straight to the lobby).
 * @example const who = pickGreeter(pack, progress, greetRng)
 */
export function pickGreeter(pack: ContentPack, p: Progress, rng: () => number): string | null {
  const able = p.roster.filter((c) => c in pack.characters && linePool(pack, poolId.greet(c)).length > 0);
  return able.length === 0 ? null : able[Math.min(able.length - 1, Math.floor(rng() * able.length))];
}

/**
 * What a device remembers of the lines it showed (critique 28: a reaction said again two care
 * actions later): by pool id, the keys (lineKey) of the last ones shown, oldest first: every
 * once-line shown (onceLine, so a "처음" line stays said however long the pool) and at most
 * LINE_MEMORY_MAX others. Kept beside the save, not in it (platform/lineMemory.ts).
 */
export type LineMemory = Readonly<Record<string, readonly string[]>>;

/** How many shown lines a pool remembers, once-lines not counted (those are all kept). */
export const LINE_MEMORY_MAX = 12;

/**
 * Words that make a line one a device shows only once while the pool has others (critique 28: a
 * reaction that says it is the first time — "처음" — reads wrong the second time).
 */
export const ONCE_WORDS: readonly string[] = ['처음'];

/** The key a line is remembered by: its speaker and its text (an edited line counts as new). */
export function lineKey(l: Pick<ScriptLine, 'speaker' | 'text'>): string {
  return `${l.speaker ?? ''}\u0000${l.text}`;
}

/** True when `l` is a line to show only once (it has one of ONCE_WORDS). */
export function onceLine(l: Pick<ScriptLine, 'text'>): boolean {
  return ONCE_WORDS.some((w) => l.text.includes(w));
}

/**
 * One line of `pool`, drawn with `rng`, that keeps away from the lines in `recent` (keys, oldest
 * first): a line never shown comes first (a once-line before the rest, so "처음" is said the first
 * time); when every line has been shown, one from the half shown longest ago. A once-line already
 * shown is left out while the pool has another line. Null for an empty pool. The pool may be
 * narrowed first (a condition, a trust tier) by whoever calls this.
 * @example freshLine(linePool(pack, poolId.care('talk', 'taeho')), memory['care_talk_taeho'] ?? [], Math.random)
 */
export function freshLine(pool: readonly ScriptLine[], recent: readonly string[], rng: () => number): ScriptLine | null {
  if (pool.length === 0) return null;
  const shownAt = new Map<string, number>();
  recent.forEach((k, i) => shownAt.set(k, i));
  const shown = (l: ScriptLine): boolean => shownAt.has(lineKey(l));
  const left = pool.filter((l) => !(onceLine(l) && shown(l)));
  const cands = left.length > 0 ? left : [...pool];
  const unseen = cands.filter((l) => !shown(l));
  const draw = (from: readonly ScriptLine[]): ScriptLine => from[Math.min(from.length - 1, Math.floor(rng() * from.length))];
  if (unseen.length > 0) {
    const once = unseen.filter(onceLine);
    return draw(once.length > 0 ? once : unseen);
  }
  const oldest = [...cands].sort((a, b) => (shownAt.get(lineKey(a)) ?? -1) - (shownAt.get(lineKey(b)) ?? -1));
  return draw(oldest.slice(0, Math.max(1, Math.ceil(oldest.length / 2))));
}

/**
 * `memory` with `line` remembered as the newest shown of pool `id` (an older entry of the same
 * line taken out, the oldest other than once-lines dropped past LINE_MEMORY_MAX). Input untouched.
 * @example memory = rememberLine(memory, 'care_talk_taeho', line)
 */
export function rememberLine(memory: LineMemory, id: string, line: Pick<ScriptLine, 'speaker' | 'text'>): LineMemory {
  const key = lineKey(line);
  const list = trimKeys([...(memory[id] ?? []).filter((k) => k !== key), key]);
  return { ...memory, [id]: list };
}

/** `keys` (oldest first) with every once-line key kept and the newest LINE_MEMORY_MAX others, in order. */
function trimKeys(keys: readonly string[]): string[] {
  const out: string[] = [];
  let room = LINE_MEMORY_MAX;
  for (let i = keys.length - 1; i >= 0; i--) {
    const k = keys[i];
    if (onceLine({ text: k.slice(k.indexOf('\u0000') + 1) })) out.push(k);
    else if (room > 0) {
      out.push(k);
      room -= 1;
    }
  }
  return out.reverse();
}

/**
 * The line memory from its stored text; anything unreadable (missing, not JSON, wrong shape)
 * reads as nothing remembered, a pool that is not a list of text as that pool not remembered.
 * @example parseLineMemory(await store.get(LINE_MEMORY_KEY))
 */
export function parseLineMemory(text: string | null): LineMemory {
  if (text === null) return {};
  try {
    const v = JSON.parse(text) as unknown;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
    const out: Record<string, string[]> = {};
    for (const [id, keys] of Object.entries(v as Record<string, unknown>)) {
      if (Array.isArray(keys) && keys.every((k) => typeof k === 'string')) out[id] = trimKeys(keys as string[]);
    }
    return out;
  } catch {
    return {};
  }
}
