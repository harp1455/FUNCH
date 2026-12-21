import type { ContentPack, StatBlock } from './types';
import type { Progress } from './progress';
import { defaultTuning, type Tuning } from './tuning';
import { effectiveStats } from './stats';
import { addFatigue } from './care';

/** State of one hunt run in progress. Plain JSON-serialisable data; not part of `Progress`. */
export type RunState = {
  runId: string;
  /** Index of the current battle in the run's `battles`. */
  index: number;
  augments: string[];
  /** Sum of the picked augments' mods per stat. */
  mods: Partial<StatBlock>;
  /** Augment ids currently on offer (non-empty only while `status` is 'pick'). */
  offer: string[];
  party: string[];
  /** Carried hp by character id; a missing key means full hp. */
  partyHp: Record<string, number>;
  /**
   * Carried ultimate gauges by character id (spec 2026-12-20-battle-ultimate §1): a won battle's
   * gauges go on into the run's next battle; a missing key means an empty gauge (0).
   */
  partyUlt: Record<string, number>;
  /**
   * 피로도 the run's battles have left so far, by character id (core/care.ts battleFatigue, added by
   * addRunFatigue); finishRun puts it into progress. A missing key (or field) means none.
   */
  fatigue?: Record<string, number>;
  /**
   * Battles of this run that were fought (played to their end, or given up inside the battle):
   * foughtBattle counts them. A run given up from its hub before any (0) pays nothing (finishRun).
   * A missing field means none.
   */
  fought?: number;
  status: 'battle' | 'pick' | 'won' | 'lost';
};

/**
 * Starts a run at battle 0, every gauge empty.
 * @throws Error on unknown run or character, or a party size outside 1..`tuning.partyMax`.
 */
export function startRun(
  runId: string, party: string[], pack: ContentPack, _rng: () => number, tuning: Tuning = defaultTuning,
): RunState {
  if (!pack.runs[runId]) throw new Error(`unknown run: ${runId}`);
  if (party.length < 1 || party.length > tuning.partyMax) {
    throw new Error(`party must be 1-${tuning.partyMax}, got ${party.length}`);
  }
  for (const c of party) if (!pack.characters[c]) throw new Error(`unknown character: ${c}`);
  return { runId, index: 0, augments: [], mods: {}, offer: [], party: [...party], partyHp: {}, partyUlt: {}, fatigue: {}, fought: 0, status: 'battle' };
}

/**
 * The run with one battle's 피로도 added (input untouched).
 * @example addRunFatigue(rs, battleFatigue(state, tuning))
 */
export function addRunFatigue(rs: RunState, gains: Record<string, number>): RunState {
  const fatigue = { ...(rs.fatigue ?? {}) };
  for (const [c, g] of Object.entries(gains)) fatigue[c] = (fatigue[c] ?? 0) + g;
  return { ...rs, fatigue };
}

/**
 * The run after one battle its party fought, won, lost or given up inside the battle: that
 * battle's 피로도 added (addRunFatigue) and the battle counted (`fought`). Input untouched.
 * @example onBattleEnd(foughtBattle(rs, battleFatigue(state, tuning)), 'win', ...)
 */
export function foughtBattle(rs: RunState, gains: Record<string, number>): RunState {
  return { ...addRunFatigue(rs, gains), fought: (rs.fought ?? 0) + 1 };
}

/**
 * Offers up to the run's `augmentChoices` augments not yet owned, sampled
 * uniformly without replacement (candidates sorted by id first, so the result
 * depends only on the rng). Status becomes 'pick'; with no candidates left the
 * offer is empty and status is 'battle' (pick skipped).
 */
export function offerAugments(rs: RunState, pack: ContentPack, rng: () => number): RunState {
  const pool = Object.keys(pack.augments).filter((id) => !rs.augments.includes(id)).sort();
  const n = Math.min(pack.runs[rs.runId].augmentChoices, pool.length);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(rng() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const offer = pool.slice(0, n);
  return { ...rs, offer, status: offer.length > 0 ? 'pick' : 'battle' };
}

/**
 * Takes an offered augment: records it, adds its mods into `rs.mods`, clears the offer.
 * @throws Error unless status is 'pick' and `augId` is in the offer.
 */
export function pickAugment(rs: RunState, augId: string, pack: ContentPack): RunState {
  if (rs.status !== 'pick') throw new Error(`cannot pick in status ${rs.status}`);
  if (!rs.offer.includes(augId)) throw new Error(`augment not on offer: ${augId}`);
  const mods = { ...rs.mods };
  for (const [k, v] of Object.entries(pack.augments[augId].mods) as [keyof StatBlock, number][]) {
    mods[k] = (mods[k] ?? 0) + v;
  }
  return { ...rs, augments: [...rs.augments, augId], mods, offer: [], status: 'battle' };
}

/**
 * Applies a battle result. 'lose' ends the run as 'lost'. 'win' carries `hpLeft`
 * and `ultLeft` (by character id; without `ultLeft` the gauges carried in stay)
 * and either finishes the run ('won' after the last battle) or advances to the
 * next battle and offers augments. A 'win' that leaves no party member with
 * hp > 0 cannot go on (R31): after the last battle it still wins the run, before
 * it the run is 'lost' (nobody is left for the next battle).
 * @example onBattleEnd(rs, 'win', hpAfterBattle(rs, allies), pack, rng, ultAfterBattle(rs, allies))
 * @throws Error unless status is 'battle'.
 */
export function onBattleEnd(
  rs: RunState, result: 'win' | 'lose', hpLeft: Record<string, number>, pack: ContentPack, rng: () => number,
  ultLeft?: Record<string, number>,
): RunState {
  if (rs.status !== 'battle') throw new Error(`cannot end a battle in status ${rs.status}`);
  if (result === 'lose') return { ...rs, status: 'lost' };
  const next: RunState = { ...rs, partyHp: { ...hpLeft }, partyUlt: { ...(ultLeft ?? rs.partyUlt) } };
  if (rs.index >= pack.runs[rs.runId].battles.length - 1) return { ...next, status: 'won' };
  if (!rs.party.some((c) => (next.partyHp[c] ?? 1) > 0)) return { ...next, status: 'lost' };
  return offerAugments({ ...next, index: rs.index + 1 }, pack, rng);
}

/**
 * Settles a finished run into a new Progress (inputs untouched; augments are
 * dropped). Won: currency, exp per party member, quest recorded once. Lost:
 * each member gets floor(exp x `tuning.loseExpRatio`) only. Either way the run's
 * 피로도 goes on each member (capped at tuning.overheatAt) and the 케어 기회 refill
 * to tuning.careMax (spec 2026-12-21-lobby-care-overheat §2) — but a run given up
 * before it fought a battle (`fought` 0) pays and refills nothing, so 포기 → 다시 토벌
 * cannot farm exp or care chances (review 2026-12-22, 전투 전 포기 보상).
 * @throws Error unless status is 'won' or 'lost'.
 */
export function finishRun(rs: RunState, p: Progress, pack: ContentPack, tuning: Tuning = defaultTuning): Progress {
  if (rs.status !== 'won' && rs.status !== 'lost') throw new Error(`run not finished: ${rs.status}`);
  const { rewards, completesQuest } = pack.runs[rs.runId];
  const out = structuredClone(p);
  const won = rs.status === 'won';
  if (!won && (rs.fought ?? 0) === 0) return out;
  const exp = won ? rewards.exp : Math.floor(rewards.exp * tuning.loseExpRatio);
  for (const c of rs.party) out.exp[c] = (out.exp[c] ?? 0) + exp;
  if (won) {
    out.currency += rewards.currency;
    if (completesQuest && !out.questsDone.includes(completesQuest)) out.questsDone.push(completesQuest);
  }
  return { ...addFatigue(out, rs.fatigue ?? {}, tuning), careLeft: tuning.careMax };
}

/**
 * Battle-ready allies: party members still alive (carried hp > 0, or no entry),
 * in party order, with stats including run mods and their carried gauge (`ult`,
 * 0 when none). Augment hp mods raise max hp but do not heal current hp (a
 * carried hp stays as is).
 */
export function alliesFor(rs: RunState, p: Progress, pack: ContentPack): { defId: string; stats: StatBlock; hp: number; ult: number }[] {
  return rs.party
    .filter((c) => (rs.partyHp[c] ?? 1) > 0)
    .map((c) => {
      const stats = effectiveStats(c, p, pack, rs.mods);
      return { defId: c, stats, hp: rs.partyHp[c] ?? stats.hp, ult: rs.partyUlt?.[c] ?? 0 };
    });
}

/**
 * The `ultLeft` to pass to `onBattleEnd` after a won battle: a gauge for EVERY party member, by
 * character id — the battle's allies theirs as the battle left it (the fallen keep theirs), and a
 * member who sat the battle out (fallen earlier) the one carried in (`rs.partyUlt`, 0 when none),
 * so a fallen member's gauge is kept (spec 2026-12-20-battle-ultimate §1). During a battle it is
 * also each member's gauge as it stands (the ally cards show it).
 * @example onBattleEnd(rs, 'win', hpAfterBattle(rs, allies), pack, rng, ultAfterBattle(rs, allies))
 */
export function ultAfterBattle(rs: RunState, allies: readonly { defId: string; ult: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of rs.party) out[c] = allies.find((a) => a.defId === c)?.ult ?? rs.partyUlt?.[c] ?? 0;
  return out;
}

/**
 * The `hpLeft` to pass to `onBattleEnd` after a battle: an explicit hp for EVERY party member —
 * survivors their remaining hp, the fallen 0, and members who sat the battle out (fallen in an
 * earlier battle, so `alliesFor` left them out) 0. A missing key would mean full hp and revive them.
 * @example onBattleEnd(rs, 'win', hpAfterBattle(rs, state.units.filter(u => u.side === 'ally')), pack, rng)
 */
export function hpAfterBattle(rs: RunState, allies: readonly { defId: string; hp: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of rs.party) out[c] = Math.max(0, allies.find((a) => a.defId === c)?.hp ?? 0);
  return out;
}
