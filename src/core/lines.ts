// Line pools (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §1, §3): scripts that
// are not scenes but lists of alternatives, one of which is shown at random — the greeting when the
// game opens, a character's word when tapped in the lobby, his reaction to a care action, the
// narration of a calmed overheat. They are md scripts like any other (design/narrative/scripts/
// lines-<char>.md), so the script editor edits them; each line of the pool is one alternative.
//   greet_<char>          greeting (접속 인사), ~20 lines
//   heat_<char>           greeting and lobby word while he is overheated (과열)
//   care_<action>_<char>  reaction to a care action (data/care_actions.json ids)
//   calm_<char>           과열 진정 with no new scene to play (the scene is passed)
// Pure: no Phaser.
import { CARE_ACTIONS, isOverheated } from './care';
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

/** The usable lines of pool `id`: those with text and no choices (none when the pack lacks it). */
export function linePool(pack: ContentPack, id: string): ScriptLine[] {
  return (pack.scripts[id] ?? []).filter((l) => l.text.trim() !== '' && !(l.choice && l.choice.length > 0));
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
