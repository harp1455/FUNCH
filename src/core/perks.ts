// What a run's augments change besides the stats (spec 2026-12-22-battle-break §4): each augment's
// `perks`, plus the set bonuses of data/synergies.json — a set is a body region (상체, 하체, 코어) or
// 열기, counted by the augments' tags, and each of its steps adds its perks once the run holds that
// many. Everything adds up into one table the battle reads. Pure: no Phaser.
import synergiesFile from '../../data/synergies.json';
import type { ContentPack, PerkKey, Perks } from './types';

/** Every perk key (types.ts PerkKey says what each does). */
export const PERK_KEYS: readonly PerkKey[] = [
  'strikeDmg', 'rushDmg', 'gripDmg', 'breaks', 'downDmg', 'rallyDmg', 'ultDmg', 'ultStart',
  'heatMax', 'heatStart', 'heatOnBreak', 'openGuard', 'counter', 'leech', 'grit', 'endure', 'rest',
  'firstHit', 'mend', 'killHeat', 'coverHeal', 'aura', 'ultGain',
];

/** One step of a set: with `at` augments of its tag, its perks count. */
export type SetStep = { at: number; text: string; perks: Perks };

/** An augment set (data/synergies.json). */
export type AugmentSet = { tag: string; name: string; steps: readonly SetStep[] };

/** The sets, in menu order. */
export const AUGMENT_SETS: readonly AugmentSet[] = synergiesFile.sets;

/** A set as a run stands: how many of its augments it holds and which steps are on. */
export type SetView = { tag: string; name: string; have: number; steps: { at: number; text: string; on: boolean }[] };

/** How many of `augments` carry `tag`. */
export function tagCount(augments: readonly string[], tag: string, pack: Pick<ContentPack, 'augments'>): number {
  return augments.filter((id) => pack.augments[id]?.tags.includes(tag)).length;
}

/**
 * The sets a run holds at least one augment of, most first (menu order among equals); with `all`,
 * the ones it holds none of too, last.
 * @example setViews(rs.augments, pack)[0] // { tag: 'upper', name: '상체', have: 2, steps: [{ at: 2, on: true, … }, …] }
 */
export function setViews(augments: readonly string[], pack: Pick<ContentPack, 'augments'>, all = false): SetView[] {
  return AUGMENT_SETS
    .map((s) => {
      const have = tagCount(augments, s.tag, pack);
      return { tag: s.tag, name: s.name, have, steps: s.steps.map(({ at, text }) => ({ at, text, on: have >= at })) };
    })
    .filter((s) => all || s.have > 0)
    .sort((a, b) => b.have - a.have);
}

/**
 * The set steps taking `id` would switch on, given the augments held: what an augment card shows
 * as its pull ("상체 2: 강타 피해 +30%").
 * @example stepsReached(rs.augments, 'arm_up', pack)
 */
export function stepsReached(augments: readonly string[], id: string, pack: Pick<ContentPack, 'augments'>): { name: string; at: number; text: string }[] {
  const tags = pack.augments[id]?.tags ?? [];
  return AUGMENT_SETS.filter((s) => tags.includes(s.tag)).flatMap((s) => {
    const next = tagCount(augments, s.tag, pack) + 1;
    return s.steps.filter((x) => x.at === next).map(({ at, text }) => ({ name: s.name, at, text }));
  });
}

/** `into` with every perk of `add` added to it (`into` is changed and returned). */
function addPerks(into: Perks, add: Perks | undefined): Perks {
  for (const [k, v] of Object.entries(add ?? {}) as [PerkKey, number][]) into[k] = (into[k] ?? 0) + v;
  return into;
}

/**
 * Everything a run's augments and their sets change, summed by perk (a missing key is 0).
 * @example startBattle(allies, enemies, pack, rng, tuning, perksOf(rs.augments, pack))
 */
export function perksOf(augments: readonly string[], pack: Pick<ContentPack, 'augments'>): Perks {
  const out: Perks = {};
  for (const id of augments) addPerks(out, pack.augments[id]?.perks);
  for (const s of AUGMENT_SETS) {
    const have = tagCount(augments, s.tag, pack);
    for (const step of s.steps) if (have >= step.at) addPerks(out, step.perks);
  }
  return out;
}
