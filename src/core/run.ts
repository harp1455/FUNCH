import type { AugmentDef, ContentPack, StatBlock } from './types';
import type { Progress } from './progress';
import { huntRecord } from './records';
import { defaultTuning, type Tuning } from './tuning';
import { effectiveStats } from './stats';
import { addFatigue } from './care';
import { addTally, currencyWithMedals, medalsOf, mergeMedals, type RunTally } from './grade';
import { battleKit, type BattleKit } from './growth';
import { perksOf } from './perks';
import { withRun } from './runSave';

/** State of one hunt run in progress. Plain JSON-serialisable data, kept in the save as `Progress.run` (core/runSave.ts) until finishRun. */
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
   * 히트 the run's battles have left so far, by character id (core/care.ts battleFatigue, added by
   * addRunFatigue); finishRun puts it into progress. A missing key (or field) means none.
   */
  fatigue?: Record<string, number>;
  /**
   * Battles of this run that were fought (played to their end, or given up inside the battle):
   * foughtBattle counts them. A run given up from its hub before any (0) pays nothing (finishRun).
   * A missing field means none.
   */
  fought?: number;
  /** What the fought battles counted up, for the medals (core/grade.ts). Missing: none fought. */
  tally?: RunTally;
  /** Times the run has dealt its augment cards again (rerollOffer); a missing field means none. */
  rerolls?: number;
  /**
   * The companion whose body the run's augments change (통합 할 일 12; spec
   * 2026-12-30-augment-body-design): chosen at the first pick (chooseBody), settled by the first card
   * (pickAugment), then fixed until the run ends. The effects still reach the whole party; the body
   * change, its words and the 히트 it leaves (bodyHeat) are his. A missing field before the first card
   * means the party's first member; after it, a run kept by an older build that has no such companion.
   */
  bodyOf?: string;
  /**
   * A 소탕 (통합 할 일 15의 2; core/sweep.ts sweepRun): won without its battles. finishRun pays it no
   * affection and refills no 케어 기회. A missing field means a run that was played.
   */
  sweep?: true;
  status: 'battle' | 'pick' | 'won' | 'lost';
};

/**
 * Starts a run at battle 0, every gauge empty; one with `openingPick` starts by offering augments.
 * @throws Error on unknown run or character, or a party size outside 1..`tuning.partyMax`.
 */
export function startRun(
  runId: string, party: string[], pack: ContentPack, rng: () => number, tuning: Tuning = defaultTuning,
): RunState {
  if (!pack.runs[runId]) throw new Error(`unknown run: ${runId}`);
  if (party.length < 1 || party.length > tuning.partyMax) {
    throw new Error(`party must be 1-${tuning.partyMax}, got ${party.length}`);
  }
  for (const c of party) if (!pack.characters[c]) throw new Error(`unknown character: ${c}`);
  const rs: RunState = { runId, index: 0, augments: [], mods: {}, offer: [], party: [...party], partyHp: {}, partyUlt: {}, fatigue: {}, fought: 0, status: 'battle' };
  return pack.runs[runId].openingPick ? offerAugments(rs, pack, rng, tuning) : rs;
}

/**
 * The run with one battle's 히트 added (input untouched).
 * @example addRunFatigue(rs, battleFatigue(state, tuning))
 */
export function addRunFatigue(rs: RunState, gains: Record<string, number>): RunState {
  const fatigue = { ...(rs.fatigue ?? {}) };
  for (const [c, g] of Object.entries(gains)) fatigue[c] = (fatigue[c] ?? 0) + g;
  return { ...rs, fatigue };
}

/**
 * The run after one battle its party fought, won, lost or given up inside the battle: that
 * battle's 히트 added (addRunFatigue), the battle counted (`fought`) and its tally added
 * (grade.ts battleTally). Input untouched.
 * @example onBattleEnd(foughtBattle(rs, battleFatigue(state, tuning), battleTally(state)), 'win', ...)
 */
export function foughtBattle(rs: RunState, gains: Record<string, number>, tally?: RunTally): RunState {
  const out = { ...addRunFatigue(rs, gains), fought: (rs.fought ?? 0) + 1 };
  return tally ? { ...out, tally: addTally(rs.tally, tally) } : out;
}

/** How often augment `id` is dealt to a run: its rarity's weight, more when it adds to a tag already held. */
function dealWeight(rs: RunState, id: string, pack: ContentPack, tuning: Tuning): number {
  const a = pack.augments[id];
  const held = rs.augments.some((x) => pack.augments[x]?.tags.some((t) => a.tags.includes(t)));
  return (tuning.rarityWeights[a.rarity] ?? 0) * (held ? tuning.tagPull : 1);
}

/** True when all `a` changes is the rest between battles, so before the last one it would do nothing. */
function onlyRest(a: AugmentDef): boolean {
  const perks = Object.keys(a.perks ?? {});
  return Object.keys(a.mods).length === 0 && perks.length > 0 && perks.every((k) => k === 'rest');
}

/**
 * Offers up to the run's `augmentChoices` augments not yet owned, dealt one by one by weight
 * (dealWeight) without replacement (candidates sorted by id first, so the result depends only on
 * the rng: one draw per card). Before the last battle the ones that only better the rest between
 * battles are left out. Status becomes 'pick'; with no candidates left the offer is empty
 * and status is 'battle' (pick skipped).
 */
export function offerAugments(rs: RunState, pack: ContentPack, rng: () => number, tuning: Tuning = defaultTuning): RunState {
  const last = rs.index >= pack.runs[rs.runId].battles.length - 1;
  const pool = Object.keys(pack.augments).filter((id) => !rs.augments.includes(id) && !(last && onlyRest(pack.augments[id]))).sort()
    .map((id) => ({ id, weight: dealWeight(rs, id, pack, tuning) }));
  const n = Math.min(pack.runs[rs.runId].augmentChoices, pool.length);
  const offer: string[] = [];
  while (offer.length < n) {
    const total = pool.reduce((sum, x) => sum + x.weight, 0);
    let at = rng() * total;
    const i = pool.findIndex((x) => (at -= x.weight) < 0);
    offer.push(pool.splice(i < 0 ? pool.length - 1 : i, 1)[0].id);
  }
  return { ...rs, offer, status: offer.length > 0 ? 'pick' : 'battle' };
}

/** How many times the run may still deal its cards again. */
export function rerollsLeft(rs: RunState, tuning: Pick<Tuning, 'augmentRerolls'> = defaultTuning): number {
  return Math.max(0, tuning.augmentRerolls - (rs.rerolls ?? 0));
}

/**
 * Deals the offer again, once per reroll the run has left; the cards on the table are left out of
 * the new deal while there are others enough.
 * @throws Error unless status is 'pick' and a reroll is left.
 */
export function rerollOffer(rs: RunState, pack: ContentPack, rng: () => number, tuning: Tuning = defaultTuning): RunState {
  if (rs.status !== 'pick') throw new Error(`cannot reroll in status ${rs.status}`);
  if (rerollsLeft(rs, tuning) === 0) throw new Error('no reroll left');
  const rest = Object.keys(pack.augments).filter((id) => !rs.augments.includes(id) && !rs.offer.includes(id));
  const augments = rest.length >= rs.offer.length ? Object.fromEntries(rest.map((id) => [id, pack.augments[id]])) : pack.augments;
  // The held augments keep their weight on what is dealt, so they stay in the pack the deal reads.
  const held = Object.fromEntries(rs.augments.filter((id) => pack.augments[id]).map((id) => [id, pack.augments[id]]));
  const next = offerAugments(rs, { ...pack, augments: { ...augments, ...held } }, rng, tuning);
  return { ...next, rerolls: (rs.rerolls ?? 0) + 1 };
}

/**
 * Takes an offered augment: records it, adds its mods into `rs.mods`, clears the offer. The first
 * card settles whose body the run's augments change (`bodyOf`, bodyOwner).
 * @throws Error unless status is 'pick' and `augId` is in the offer.
 */
export function pickAugment(rs: RunState, augId: string, pack: ContentPack): RunState {
  if (rs.status !== 'pick') throw new Error(`cannot pick in status ${rs.status}`);
  if (!rs.offer.includes(augId)) throw new Error(`augment not on offer: ${augId}`);
  const mods = { ...rs.mods };
  for (const [k, v] of Object.entries(pack.augments[augId].mods) as [keyof StatBlock, number][]) {
    mods[k] = (mods[k] ?? 0) + v;
  }
  const out: RunState = { ...rs, augments: [...rs.augments, augId], mods, offer: [], status: 'battle' };
  if (rs.augments.length === 0) out.bodyOf = bodyOwner(rs)!;
  return out;
}

/**
 * Whose body the run's augments change: the companion the first card settled (`bodyOf`); before it,
 * the one chosen so far, else the party's first member. Null for a run past its first card with no
 * such companion (kept by an older build), and for a settled one no longer in the party.
 * @example bodyOwner(startRun('ch1_hunt1', ['taeho', 'ijun'], pack, rng)) // 'taeho'
 */
export function bodyOwner(rs: RunState): string | null {
  const kept = rs.bodyOf !== undefined && rs.party.includes(rs.bodyOf) ? rs.bodyOf : null;
  return rs.augments.length > 0 ? kept : kept ?? rs.party[0] ?? null;
}

/**
 * The run with `char` chosen for the body its augments change: only at a pick before the first
 * card, and only for a party member; otherwise `rs` itself (the first card fixed it).
 * @example setRun(scene, { ...session, rs: chooseBody(session.rs, 'ijun') })
 */
export function chooseBody(rs: RunState, char: string): RunState {
  if (rs.status !== 'pick' || rs.augments.length > 0 || !rs.party.includes(char)) return rs;
  return { ...rs, bodyOf: char };
}

/**
 * The 히트 the run's body change leaves (통합 할 일 12; world rules §3.1: 증폭 is using his power):
 * `tuning.augmentHeat` for each augment taken, on the companion whose body they changed (bodyOwner),
 * by character id; nothing with augmentHeat 0, no augment or no such companion. finishRun adds it
 * to the battles' 히트.
 * @example bodyHeat({ ...rs, augments: ['arm_up', 'chest_up'], bodyOf: 'ijun' }, tuning) // { ijun: 6 }
 */
export function bodyHeat(rs: RunState, tuning: Pick<Tuning, 'augmentHeat'> = defaultTuning): Record<string, number> {
  const who = rs.augments.length > 0 ? bodyOwner(rs) : null;
  const heat = tuning.augmentHeat * rs.augments.length;
  return who !== null && heat > 0 ? { [who]: heat } : {};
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
  ultLeft?: Record<string, number>, tuning: Tuning = defaultTuning,
): RunState {
  if (rs.status !== 'battle') throw new Error(`cannot end a battle in status ${rs.status}`);
  if (result === 'lose') return { ...rs, status: 'lost' };
  const next: RunState = { ...rs, partyHp: { ...hpLeft }, partyUlt: { ...(ultLeft ?? rs.partyUlt) } };
  if (rs.index >= pack.runs[rs.runId].battles.length - 1) return { ...next, status: 'won' };
  if (!rs.party.some((c) => (next.partyHp[c] ?? 1) > 0)) return { ...next, status: 'lost' };
  return offerAugments({ ...next, index: rs.index + 1 }, pack, rng, tuning);
}

/**
 * The run given up where it stands (the lobby's 그만두기 for a run left when the app closed,
 * scenes/resumePopup.ts): a run between battles or at its augment pick ends 'lost' (no offer left),
 * as 토벌 포기 does; a finished run is returned as it is. finishRun then pays it as a loss, or nothing
 * before its first battle.
 * @example const rs = abandonRun(saved.rs);
 */
export function abandonRun(rs: RunState): RunState {
  return rs.status === 'won' || rs.status === 'lost' ? rs : { ...rs, offer: [], status: 'lost' };
}

/**
 * The run with its party rested for the next battle (spec §7): each member gets `restRatio` of his
 * max hp back (more with the `rest` perk of the run or of anyone in the party), and one who fell
 * stands up with `reviveRatio` of it. A finished run is returned as it is.
 * @example this.ctx.run = restBetween(onBattleEnd(...), progress, pack, tuning)
 */
export function restBetween(rs: RunState, p: Progress, pack: ContentPack, tuning: Tuning = defaultTuning): RunState {
  if (rs.status === 'won' || rs.status === 'lost') return rs;
  const kits = rs.party.map((c) => battleKit(c, p, pack, tuning));
  const share = tuning.restRatio + (perksOf(rs.augments, pack).rest ?? 0) + kits.reduce((sum, k) => sum + (k.perks.rest ?? 0), 0);
  const partyHp: Record<string, number> = {};
  for (const c of rs.party) {
    const max = effectiveStats(c, p, pack, rs.mods, tuning).hp;
    const hp = rs.partyHp[c] ?? max;
    partyHp[c] = hp > 0 ? Math.min(max, hp + Math.round(max * share)) : Math.round(max * tuning.reviveRatio);
  }
  return { ...rs, partyHp };
}

/**
 * Settles a finished run into a new Progress (inputs untouched; augments are
 * dropped). Won: currency (more with medals, core/grade.ts), exp per party member, quest recorded once. Lost:
 * each member gets floor(exp x `tuning.loseExpRatio`) only. Either way the run's
 * 히트 (its battles', and what its body change left, bodyHeat) goes on each member (capped at
 * tuning.overheatAt) and the 케어 기회 refill
 * to tuning.careMax (spec 2026-12-21-lobby-care-overheat §2) — but a run given up
 * before it fought a battle (`fought` 0) pays and refills nothing, so 포기 → 다시 토벌
 * cannot farm exp or care chances (review 2026-12-22, 전투 전 포기 보상). The hunt's record
 * (progress.ts HuntRecord, under the id of the run played) counts the loss (`lost` + 1); a win
 * sets `lost` to 0, counts a clear, keeps the fewer rounds (a run with no tally leaves `best` as it
 * was) and adds the medals it earned, making the record when there is none (통합 할 일 15). A won
 * run also brings each of its party closer: `tuning.winAffection` affection, `winAffectionMedals`
 * when it earned every one of its medals. A 소탕 (`sweep`, core/sweep.ts) is paid as a win but adds
 * no affection and leaves the 케어 기회 as they were.
 * The run the save kept (Progress.run, core/runSave.ts) is taken out, also for a run that pays nothing.
 * @throws Error unless status is 'won' or 'lost'.
 */
export function finishRun(rs: RunState, p: Progress, pack: ContentPack, tuning: Tuning = defaultTuning): Progress {
  if (rs.status !== 'won' && rs.status !== 'lost') throw new Error(`run not finished: ${rs.status}`);
  const { rewards, completesQuest } = pack.runs[rs.runId];
  // The run is settled here, so the save stops keeping it (core/runSave.ts): in the same write as its pay.
  const out = structuredClone(withRun(p, null));
  const won = rs.status === 'won';
  if (!won && (rs.fought ?? 0) === 0) return out;
  // The hunt's record (HuntRecord): a loss adds one to `lost`; a win sets it back to 0 and adds the
  // clear, the rounds and the medals. Keys this build does not know stay as they were.
  const record = out.hunts?.[rs.runId];
  if (!won) out.hunts = { ...out.hunts, [rs.runId]: { ...record, lost: (record?.lost ?? 0) + 1 } };
  const medals = won ? medalsOf(rs, pack, tuning) : [];
  if (won) {
    const had = huntRecord(out, rs.runId), rounds = rs.tally?.rounds;
    const best = rounds === undefined ? had.best : Math.min(had.best ?? rounds, rounds);
    out.hunts = {
      ...out.hunts,
      [rs.runId]: {
        ...record, lost: 0, clears: had.clears + 1, ...(best === null ? {} : { best }),
        medals: mergeMedals(had.medals, medals.filter((m) => m.earned).map((m) => m.id)),
      },
    };
  }
  const exp = won ? rewards.exp : Math.floor(rewards.exp * tuning.loseExpRatio);
  for (const c of rs.party) out.exp[c] = (out.exp[c] ?? 0) + exp;
  if (won) {
    out.currency += currencyWithMedals(rs, pack, tuning);
    if (completesQuest && !out.questsDone.includes(completesQuest)) out.questsDone.push(completesQuest);
    const closer = medals.length > 0 && medals.every((m) => m.earned) ? tuning.winAffectionMedals : tuning.winAffection;
    if (!rs.sweep) for (const c of rs.party) out.affection[c] = (out.affection[c] ?? 0) + closer;
  }
  const heat = { ...(rs.fatigue ?? {}) };
  for (const [c, g] of Object.entries(bodyHeat(rs, tuning))) heat[c] = (heat[c] ?? 0) + g;
  const settled = addFatigue(out, heat, tuning);
  // A sweep refills no 케어 기회 (spec 2026-12-30-sweep-design §4): sweeping again and again cannot buy care.
  return rs.sweep ? settled : { ...settled, careLeft: tuning.careMax };
}

/**
 * True when save `p` has settled a hunt that fought: one won (its quest is done) or lost after a
 * battle (it has a record). A new game, or one whose only hunts were given up before a battle,
 * has not: its next hunt is its first (settings.ts battleStart opens it manual at 1×).
 * @example foughtBefore(newProgress(pack), pack) // false
 */
export function foughtBefore(p: Progress, pack: ContentPack): boolean {
  if (Object.keys(p.hunts ?? {}).length > 0) return true;
  return Object.values(pack.runs).some((r) => r.completesQuest !== undefined && p.questsDone.includes(r.completesQuest));
}

/**
 * Battle-ready allies: party members still alive (carried hp > 0, or no entry),
 * in party order, with stats including run mods and their carried gauge (`ult`,
 * 0 when none) and what each has learned (growth.ts battleKit). Augment hp mods raise max hp but do
 * not heal current hp (a carried hp stays as is).
 */
export function alliesFor(
  rs: RunState, p: Progress, pack: ContentPack, tuning: Tuning = defaultTuning,
): ({ defId: string; stats: StatBlock; hp: number; ult: number } & BattleKit)[] {
  return rs.party
    .filter((c) => (rs.partyHp[c] ?? 1) > 0)
    .map((c) => {
      const stats = effectiveStats(c, p, pack, rs.mods, tuning);
      return { defId: c, stats, hp: rs.partyHp[c] ?? stats.hp, ult: rs.partyUlt?.[c] ?? 0, ...battleKit(c, p, pack, tuning) };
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
