// The party screen's rules (docs/ui/ui-direction.md §3.6, R13), pure so they are unit-tested in
// Node: how a tap on a character chip changes the draft party, when a party may be saved
// (1..partyMax, R26), 전투력 (combat power: a display rating from config weights; battles never
// read it) and the detail panel's six stat rows with the upgrade each one offers.
import { chapterIdOf } from './chapter';
import { learnedSkills } from './growth';
import { effectiveStats, STAT_KEYS, upgradeCost } from './stats';
import type { Progress } from './progress';
import { defaultTuning, type Tuning } from './tuning';
import type { AttackType, ContentPack, StatBlock } from './types';

/** What a chip tap did: the new draft party and the change made. */
export type ChipResult = {
  /** The party after the tap (a new array, also when nothing changed). */
  party: string[];
  /**
   * `added` to the first empty slot, `removed` (the slots after it close up), `full` (no change),
   * or `fixed`: a 고정 출격 member stays (no change).
   */
  change: 'added' | 'removed' | 'full' | 'fixed';
};

/**
 * A tap on a character's chip: a member leaves the party, anyone else goes into the first empty
 * slot — unless all `max` slots are taken. A member of `fixed` (고정 출격, fixedMembers) never
 * leaves. The input is not mutated.
 * @example toggleMember(['kai'], 'ren', tuning.partyMax) // { party: ['kai', 'ren'], change: 'added' }
 * @example toggleMember(['kai', 'ren'], 'kai', 5, ['kai']) // { party: ['kai', 'ren'], change: 'fixed' }
 */
export function toggleMember(party: readonly string[], id: string, max: number, fixed: readonly string[] = []): ChipResult {
  if (party.includes(id) && fixed.includes(id)) return { party: [...party], change: 'fixed' };
  if (party.includes(id)) return { party: party.filter(m => m !== id), change: 'removed' };
  if (party.length >= max) return { party: [...party], change: 'full' };
  return { party: [...party, id], change: 'added' };
}

/**
 * 고정 출격 (통합 할 일 8): who must sortie on hunt `runId`, by character id: the run's own `fixed`
 * when it has one (an empty list fixes no one), else the `fixed` of the first chapter that lists
 * the run as a node; with `runId` null (the party edited without a hunt) the `fixed` of the
 * chapter the lobby shows (chapter.ts chapterIdOf). Only characters the pack knows and the roster
 * holds, each once, at most `max`, in the list's order. [] for a run the pack does not have, and
 * for a hunt no chapter lists and with no `fixed` of its own (a season hunt, a rematch).
 * @example fixedMembers(pack, progress, 'ch1_hunt1', tuning.partyMax) // ['taeho', 'ijun'] once ch1 fixes them
 */
export function fixedMembers(pack: Pick<ContentPack, 'runs' | 'chapters' | 'characters'>, p: Pick<Progress, 'roster' | 'chapter'>, runId: string | null, max: number): string[] {
  let list: unknown;
  if (runId === null) list = pack.chapters[chapterIdOf(pack as ContentPack, p as Progress)]?.fixed;
  else {
    const run = Object.hasOwn(pack.runs, runId) ? pack.runs[runId] : undefined;
    if (!run) return [];
    list = run.fixed ?? Object.values(pack.chapters).find(c => c.nodes.some(n => n.type === 'run' && n.ref === runId))?.fixed;
  }
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const id of list) {
    if (typeof id === 'string' && Object.hasOwn(pack.characters, id) && p.roster.includes(id) && !out.includes(id)) out.push(id);
  }
  return out.slice(0, Math.max(0, max));
}

/**
 * `party` with the 고정 출격 members in front: `fixed` first (in its order), then the rest of
 * `party` in its order, at most `max`. The inputs are not mutated.
 * @example withFixed(['ren'], ['kai'], 5) // ['kai', 'ren']
 */
export function withFixed(party: readonly string[], fixed: readonly string[], max: number): string[] {
  return [...fixed, ...party.filter(id => !fixed.includes(id))].slice(0, Math.max(0, max));
}

/**
 * True when a party may be saved as progress.party: 1 to `max` members, none twice.
 * @example isPartyValid([], tuning.partyMax) // false — 편성 완료 is disabled
 */
export function isPartyValid(party: readonly string[], max: number): boolean {
  return party.length >= 1 && party.length <= max && new Set(party).size === party.length;
}

/**
 * 전투력: the stats weighted by `weights` (tuning.powerWeights), summed and rounded.
 * @example combatPower(effectiveStats('kai', p, pack), tuning.powerWeights) // 262 with the shipped config
 */
export function combatPower(stats: StatBlock, weights: StatBlock): number {
  return Math.round(STAT_KEYS.reduce((sum, k) => sum + stats[k] * weights[k], 0));
}

/**
 * The party's total 전투력: each member's combatPower, summed (0 for an empty party).
 * @example partyPower(draft, c => effectiveStats(c, p, pack), tuning.powerWeights)
 */
export function partyPower(party: readonly string[], statsOf: (char: string) => StatBlock, weights: StatBlock): number {
  return party.reduce((sum, c) => sum + combatPower(statsOf(c), weights), 0);
}

/** One stat of the detail panel: its value and the upgrade it offers. */
export type StatRow = {
  stat: keyof StatBlock;
  /** The effective value now (effectiveStats, no run mods). */
  value: number;
  /** Levels bought so far (0 when the pack sells no upgrade for this stat). */
  level: number;
  /** The upgrade's max level; null when the pack sells no upgrade for this stat. */
  maxLevel: number | null;
  /** The price of the next level (upgradeCost); null when there is no upgrade or it is maxed. */
  cost: number | null;
  /** How much the effective value rises with the next level (after clamping); null with no offer. */
  gain: number | null;
  /** True when there is an offer and the currency covers it. */
  affordable: boolean;
};

/**
 * The six stats of `charId` in STAT_KEYS order, each with its upgrade offer (what buyUpgrade
 * would do next). The preview gain is measured on effectiveStats, so a clamped stat shows what
 * it really gets.
 * @throws Error on unknown character (programming error).
 * @example statRows('kai', progress, pack)[0] // { stat: 'hp', value: 100, level: 0, maxLevel: 10, cost: 50, gain: 10, affordable: false }
 */
export function statRows(charId: string, p: Progress, pack: ContentPack): StatRow[] {
  const now = effectiveStats(charId, p, pack);
  return STAT_KEYS.map(stat => {
    const def = pack.upgrades.find(u => u.stat === stat);
    const level = p.upgradeLevels[charId]?.[stat] ?? 0;
    if (!def) return { stat, value: now[stat], level, maxLevel: null, cost: null, gain: null, affordable: false };
    if (level >= def.maxLevel) return { stat, value: now[stat], level, maxLevel: def.maxLevel, cost: null, gain: null, affordable: false };
    const next: Progress = { ...p, upgradeLevels: { ...p.upgradeLevels, [charId]: { ...p.upgradeLevels[charId], [stat]: level + 1 } } };
    const cost = upgradeCost(def, level);
    return {
      stat, value: now[stat], level, maxLevel: def.maxLevel, cost,
      gain: effectiveStats(charId, next, pack)[stat] - now[stat], affordable: p.currency >= cost,
    };
  });
}

/** The attack types, in the order every screen lists them. */
export const ATTACK_TYPES: readonly AttackType[] = ['strike', 'rush', 'grip'];

/**
 * The attack types a character can strike with now: his learned skills', in ATTACK_TYPES order. A
 * weakness only counts against these, so the party screen shows them.
 * @example attackTypesOf('taeho', progress, pack, tuning) // ['strike', 'grip']
 */
export function attackTypesOf(char: string, p: Progress, pack: ContentPack, tuning: Pick<Tuning, 'levelMax' | 'levelExpBase' | 'levelExpStep'> = defaultTuning): AttackType[] {
  const has = new Set(learnedSkills(char, p, pack, tuning).map(id => pack.skills[id]?.type));
  return ATTACK_TYPES.filter(t => has.has(t));
}

/** One kind of enemy a run holds: how many of it, and whether it stands in the last battle. */
export type RunFoe = { id: string; count: number; last: boolean };

/**
 * The enemies of a run, each kind once, in the order they are met.
 * @example runFoes(pack, 'ch1_hunt1') // dumbbell x2, treadmill x1, smith x1 (last)
 */
export function runFoes(pack: Pick<ContentPack, 'runs'>, runId: string): RunFoe[] {
  const battles = pack.runs[runId]?.battles ?? [];
  const out = new Map<string, RunFoe>();
  battles.forEach((foes, i) => foes.forEach(id => {
    const f = out.get(id) ?? { id, count: 0, last: false };
    out.set(id, { id, count: f.count + 1, last: f.last || i === battles.length - 1 });
  }));
  return [...out.values()];
}
