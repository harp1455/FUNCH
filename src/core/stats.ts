import type { ContentPack, StatBlock, UpgradeDef } from './types';
import type { Progress } from './progress';
import { evaluate } from './conditions';
import { levelOf } from './growth';
import { defaultTuning, type Tuning } from './tuning';

/** The six stats, in the order the UI lists them. */
export const STAT_KEYS: readonly (keyof StatBlock)[] = ['hp', 'atk', 'def', 'spd', 'crit', 'reflect'];

/** The stats a character's level raises. */
const LEVEL_STATS: readonly (keyof StatBlock)[] = ['hp', 'atk', 'def'];

/**
 * A character's effective stats: base (hp, atk and def grown by `levelGrowth` per level above 1,
 * at least `levelGrowthMin` each per level, core/growth.ts) + sum(강화 level x perLevel) + scene bonuses + optional run mods. `crit` and `reflect` clamp to [0,1]; every other stat
 * is floored at 0 (never negative) with no upper bound.
 * @throws Error on unknown character (programming error).
 */
export function effectiveStats(
  charId: string,
  p: Progress,
  pack: ContentPack,
  runMods: Partial<StatBlock> = {},
  tuning: Pick<Tuning, 'levelMax' | 'levelExpBase' | 'levelExpStep' | 'levelGrowth' | 'levelGrowthMin'> = defaultTuning,
): StatBlock {
  const def = pack.characters[charId];
  if (!def) throw new Error(`unknown character: ${charId}`);
  const out: StatBlock = { ...def.base };
  const above = levelOf(p, charId, tuning) - 1;
  for (const k of LEVEL_STATS) out[k] += Math.max(above * tuning.levelGrowthMin, Math.round(def.base[k] * (above * tuning.levelGrowth)));
  const levels = p.upgradeLevels[charId] ?? {};
  for (const u of pack.upgrades) out[u.stat] += (levels[u.stat] ?? 0) * u.perLevel;
  const bonus = p.sceneBonuses[charId] ?? {};
  for (const k of STAT_KEYS) {
    const v = out[k] + (bonus[k] ?? 0) + (runMods[k] ?? 0);
    const hi = k === 'crit' || k === 'reflect' ? 1 : Infinity;
    out[k] = Math.min(hi, Math.max(0, v));
  }
  return out;
}

/** Price of the next level, given the CURRENT `level` (level 0 costs `costBase`). */
export function upgradeCost(def: UpgradeDef, level: number): number {
  return Math.round(def.costBase * def.costGrowth ** level);
}

/**
 * Buys one level of `stat` for `charId`. Returns a new Progress (input is not
 * mutated), or `{error:'max'}` (checked first) / `{error:'currency'}`.
 * @throws Error on unknown character or stat (programming error).
 */
export function buyUpgrade(
  p: Progress,
  charId: string,
  stat: keyof StatBlock,
  pack: ContentPack,
): Progress | { error: 'max' | 'currency' } {
  if (!pack.characters[charId]) throw new Error(`unknown character: ${charId}`);
  const def = pack.upgrades.find((u) => u.stat === stat);
  if (!def) throw new Error(`unknown upgrade stat: ${stat}`);
  const level = p.upgradeLevels[charId]?.[stat] ?? 0;
  if (level >= def.maxLevel) return { error: 'max' };
  const cost = upgradeCost(def, level);
  if (p.currency < cost) return { error: 'currency' };
  const out = structuredClone(p);
  out.currency -= cost;
  (out.upgradeLevels[charId] ??= {})[stat] = level + 1;
  return out;
}

/** True when `charId` has an upgrade that `p`'s currency buys now. */
export function canUpgrade(p: Progress, charId: string, pack: ContentPack): boolean {
  const levels = p.upgradeLevels[charId] ?? {};
  return pack.upgrades.some((u) => (levels[u.stat] ?? 0) < u.maxLevel && p.currency >= upgradeCost(u, levels[u.stat] ?? 0));
}

/** Outfit ids (data order) whose requirements are met, using stats without run mods. */
export function unlockedOutfits(charId: string, p: Progress, pack: ContentPack): string[] {
  const def = pack.characters[charId];
  if (!def) throw new Error(`unknown character: ${charId}`);
  const statsOf = (c: string): StatBlock => effectiveStats(c, p, pack);
  return def.outfits.filter((o) => evaluate(o.requires, p, statsOf).ok).map((o) => o.id);
}
