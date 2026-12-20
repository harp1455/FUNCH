import type { ContentPack, SkillDef, StatBlock } from './types';
import { defaultTuning, type Tuning } from './tuning';

/**
 * A combatant. `patternStep` is the enemy's pattern pointer (0 for allies). `ult` is an ally's
 * ultimate gauge, 0..`tuning.ultMax` (always 0 for an enemy: enemies have no gauge).
 */
export type Unit = {
  uid: string;
  defId: string;
  side: 'ally' | 'enemy';
  stats: StatBlock;
  hp: number;
  cooldowns: Record<string, number>;
  guard: boolean;
  patternStep: number;
  ult: number;
};

/**
 * One logged battle event. `guard` events have dst = src. `amount` is the damage dealt to `dst`
 * (damage, reflect) or the hp it actually regained (heal: capped at max hp, so 0 on a full unit).
 * `ultimate` opens an action in which `src` uses its ultimate (its effects follow).
 */
export type BattleEvent = {
  t: 'damage' | 'heal' | 'guard' | 'reflect' | 'crit' | 'defeat' | 'turn' | 'ultimate';
  src: string;
  dst?: string;
  amount?: number;
};

/** Full battle state. `turnQueue[0]` is the current actor. */
export type BattleState = {
  units: Unit[];
  turnQueue: string[];
  round: number;
  log: BattleEvent[];
  result: 'ongoing' | 'win' | 'lose';
};

const unitOf = (s: BattleState, uid: string): Unit => {
  const u = s.units.find((x) => x.uid === uid);
  if (!u) throw new Error(`unknown unit: ${uid}`);
  return u;
};
const alive = (s: BattleState, side?: Unit['side']): Unit[] =>
  s.units.filter((u) => u.hp > 0 && (side === undefined || u.side === side));
const skillOf = (pack: ContentPack, id: string): SkillDef => {
  const sk = pack.skills[id];
  if (!sk) throw new Error(`unknown skill: ${id}`);
  return sk;
};
const skillsOf = (u: Unit, pack: ContentPack): string[] =>
  u.side === 'ally' ? pack.characters[u.defId].skills : pack.enemies[u.defId].pattern;
/** An ally's ultimate skill id, or null (an enemy, or a character without one). */
const ultimateOf = (u: Unit, pack: ContentPack): string | null =>
  u.side === 'ally' ? pack.characters[u.defId].ultimate ?? null : null;

/** Fills an ally's gauge by `by`, up to `tuning.ultMax`; an enemy has no gauge. */
function charge(u: Unit, by: number, tuning: Tuning): void {
  if (u.side === 'ally' && by > 0) u.ult = Math.min(tuning.ultMax, u.ult + by);
}

/** First unit (in unit order, so ties go to the lowest uid) minimizing `key`. */
function lowest(list: Unit[], key: (u: Unit) => number): Unit {
  return list.reduce((best, u) => (key(u) < key(best) ? u : best));
}

/** Targets a unit's skill would hit, shared by `intentOf` and `autoAct`. */
function pickTargets(s: BattleState, actor: Unit, skill: SkillDef): string[] {
  if (skill.kind === 'damage') {
    const foes = alive(s, actor.side === 'ally' ? 'enemy' : 'ally');
    if (foes.length === 0) return [];
    return skill.target === 'allEnemies' ? foes.map((u) => u.uid) : [lowest(foes, (u) => u.hp).uid];
  }
  if (skill.target === 'ally') {
    return [lowest(alive(s, actor.side), (u) => u.hp / u.stats.hp).uid];
  }
  return [actor.uid];
}

function rebuildQueue(s: BattleState): string[] {
  return alive(s)
    .sort((a, b) => b.stats.spd - a.stats.spd || (a.side === b.side ? 0 : a.side === 'ally' ? -1 : 1))
    .map((u) => u.uid);
}

function checkResult(s: BattleState): void {
  if (alive(s, 'enemy').length === 0) s.result = 'win';
  else if (alive(s, 'ally').length === 0) s.result = 'lose';
}

function beginTurn(s: BattleState): void {
  const u = unitOf(s, s.turnQueue[0]);
  s.log.push({ t: 'turn', src: u.uid });
  for (const k of Object.keys(u.cooldowns)) u.cooldowns[k] = Math.max(0, u.cooldowns[k] - 1);
}

/** Removes the finished actor, skips the dead, rolls the round over, and starts the next turn. */
function advance(s: BattleState, tuning: Tuning): void {
  s.turnQueue.shift();
  s.turnQueue = s.turnQueue.filter((uid) => unitOf(s, uid).hp > 0);
  checkResult(s);
  if (s.result !== 'ongoing') return;
  if (s.turnQueue.length === 0) {
    s.round += 1;
    if (s.round > tuning.battleRoundLimit) {
      s.result = 'lose';
      return;
    }
    s.turnQueue = rebuildQueue(s);
  }
  beginTurn(s);
}

/** A damage skill's raw hit before guard: power x atk (x the crit bonus) - def. */
function rawDamage(actor: Unit, dst: Unit, skill: SkillDef, crit: boolean, tuning: Tuning): number {
  return Math.round(skill.power * actor.stats.atk * (crit ? 1 + tuning.critMultiplier : 1) - dst.stats.def);
}

/** The amount a raw hit does to `dst`: at least 1, halved (at least 1) by a guard. */
function landed(raw: number, dst: Unit): number {
  const amount = Math.max(1, raw);
  return dst.guard ? Math.max(1, Math.round(amount / 2)) : amount;
}

/**
 * Applies damage to `dst` (guard halving and clearing, defeat event; a struck ally's gauge gains
 * `ultGainHit`). Returns the final amount.
 */
function hit(s: BattleState, src: Unit, dst: Unit, raw: number, tuning: Tuning): number {
  const amount = landed(raw, dst);
  dst.guard = false;
  dst.hp = Math.max(0, dst.hp - amount);
  s.log.push({ t: 'damage', src: src.uid, dst: dst.uid, amount });
  if (amount > 0) charge(dst, tuning.ultGainHit, tuning);
  return amount;
}

function defeatCheck(s: BattleState, u: Unit): void {
  if (u.hp === 0) s.log.push({ t: 'defeat', src: u.uid });
}

/**
 * Starts a battle: allies `a0..` and enemies `e0..` in the given order, round 1.
 * `hp` defaults to `stats.hp`; `ult` (a gauge carried in from the run) to 0, kept within 0..`tuning.ultMax`.
 * @throws Error unless there are 1 to `tuning.partyMax` allies; on unknown character or enemy ids.
 */
export function startBattle(
  allies: { defId: string; stats: StatBlock; hp?: number; ult?: number }[],
  enemyIds: string[],
  pack: ContentPack,
  _rng: () => number,
  tuning: Tuning = defaultTuning,
): BattleState {
  if (allies.length < 1 || allies.length > tuning.partyMax) throw new Error(`allies must be 1-${tuning.partyMax}, got ${allies.length}`);
  const units: Unit[] = [];
  allies.forEach((a, i) => {
    if (!pack.characters[a.defId]) throw new Error(`unknown character: ${a.defId}`);
    units.push({
      uid: `a${i}`, defId: a.defId, side: 'ally', stats: { ...a.stats },
      hp: a.hp ?? a.stats.hp, cooldowns: {}, guard: false, patternStep: 0,
      ult: Math.max(0, Math.min(tuning.ultMax, a.ult ?? 0)),
    });
  });
  enemyIds.forEach((id, i) => {
    const e = pack.enemies[id];
    if (!e) throw new Error(`unknown enemy: ${id}`);
    units.push({
      uid: `e${i}`, defId: id, side: 'enemy', stats: { ...e.base },
      hp: e.base.hp, cooldowns: {}, guard: false, patternStep: 0, ult: 0,
    });
  });
  const s: BattleState = { units, turnQueue: [], round: 1, log: [], result: 'ongoing' };
  checkResult(s);
  if (s.result === 'ongoing') {
    s.turnQueue = rebuildQueue(s);
    beginTurn(s);
  }
  return s;
}

/**
 * Preview of an enemy's next action: its next pattern skill and the targets it
 * would hit in the current state. Same targeting as `autoAct`.
 * @throws Error on a non-enemy uid.
 */
export function intentOf(s: BattleState, enemyUid: string, pack: ContentPack): { skill: string; targets: string[] } {
  const u = unitOf(s, enemyUid);
  if (u.side !== 'enemy') throw new Error(`not an enemy: ${enemyUid}`);
  const pattern = pack.enemies[u.defId].pattern;
  const skill = pattern[u.patternStep % pattern.length];
  return { skill, targets: pickTargets(s, u, skillOf(pack, skill)) };
}

/**
 * The damage `skillId` from `actorUid` would do to `targetUid` now, without a crit or a
 * reflect: the same rule as the hit itself (power x atk - def, at least 1, halved by a guard).
 * What an enemy intent badge shows (docs/ui/ui-direction.md §3.8).
 * @throws Error on an unknown unit or skill.
 */
export function previewDamage(
  s: BattleState, actorUid: string, targetUid: string, skillId: string, pack: ContentPack, tuning: Tuning = defaultTuning,
): number {
  return landed(rawDamage(unitOf(s, actorUid), unitOf(s, targetUid), skillOf(pack, skillId), false, tuning), unitOf(s, targetUid));
}

/**
 * True when `uid` is a living ally whose character has an ultimate and whose gauge is full: on
 * its own turn it may use the ultimate (act), and AUTO uses it first with `tuning.ultAuto`.
 * @example canUltimate(state, state.turnQueue[0], pack, tuning) // show the ultimate button
 */
export function canUltimate(s: BattleState, uid: string, pack: ContentPack, tuning: Tuning = defaultTuning): boolean {
  const u = unitOf(s, uid);
  return u.hp > 0 && ultimateOf(u, pack) !== null && u.ult >= tuning.ultMax;
}

function perform(
  state: BattleState, actorUid: string, skillId: string, targetUid: string | null,
  pack: ContentPack, rng: () => number, tuning: Tuning,
): BattleState {
  if (state.result !== 'ongoing') return state;
  if (state.turnQueue[0] !== actorUid) throw new Error(`not ${actorUid}'s turn`);
  const s = structuredClone(state);
  const actor = unitOf(s, actorUid);
  // The ultimate is no normal skill: it needs a full gauge, and its cooldown is ignored.
  const ultimate = !skillsOf(actor, pack).includes(skillId) && ultimateOf(actor, pack) === skillId;
  if (!skillsOf(actor, pack).includes(skillId) && !ultimate) throw new Error(`${actorUid} has no skill ${skillId}`);
  const skill = skillOf(pack, skillId);
  if (ultimate && actor.ult < tuning.ultMax) throw new Error(`${actorUid}'s ultimate is not charged (${actor.ult}/${tuning.ultMax})`);
  if (!ultimate && actor.side === 'ally' && (actor.cooldowns[skillId] ?? 0) > 0) throw new Error(`${skillId} is on cooldown`);

  let targets: Unit[];
  if (skill.target === 'allEnemies') targets = alive(s, actor.side === 'ally' ? 'enemy' : 'ally');
  else if (skill.target === 'self') targets = [actor];
  else {
    if (targetUid === null) throw new Error('target required');
    const t = unitOf(s, targetUid);
    const want = skill.target === 'enemy' ? (actor.side === 'ally' ? 'enemy' : 'ally') : actor.side;
    if (t.hp <= 0 || t.side !== want) throw new Error(`invalid target ${targetUid}`);
    targets = [t];
  }

  if (ultimate) {
    // The gauge is spent as the ultimate starts: damage taken during it (a reflect) fills it again.
    s.log.push({ t: 'ultimate', src: actor.uid });
    actor.ult = 0;
  }
  for (const t of targets) {
    if (skill.kind === 'damage') {
      const crit = rng() < actor.stats.crit;
      const raw = rawDamage(actor, t, skill, crit, tuning);
      const dealt = hit(s, actor, t, raw, tuning);
      if (crit) s.log.push({ t: 'crit', src: actor.uid, dst: t.uid });
      defeatCheck(s, t);
      // The reflect roll is always drawn (the stream stays the same), but only a target still
      // standing reflects: a unit the hit killed does nothing (R31), so the last ally falling can
      // never win the battle by reflecting into the last enemy.
      const reflects = rng() < t.stats.reflect;
      if (reflects && t.hp > 0 && actor.hp > 0) {
        const back = Math.max(1, Math.round(dealt * tuning.reflectRatio));
        actor.hp = Math.max(0, actor.hp - back);
        s.log.push({ t: 'reflect', src: t.uid, dst: actor.uid, amount: back });
        charge(actor, tuning.ultGainHit, tuning);
        defeatCheck(s, actor);
        // An attacker the reflect killed stops (R33): the rest of an all-enemies skill misses.
        if (actor.hp === 0) break;
      }
    } else if (skill.kind === 'heal') {
      // The event carries the hp actually restored (R27): a heal past max hp reports only what fit.
      const before = t.hp;
      t.hp = Math.min(t.stats.hp, t.hp + Math.round(skill.power * actor.stats.atk));
      s.log.push({ t: 'heal', src: actor.uid, dst: t.uid, amount: t.hp - before });
    } else {
      t.guard = true;
      s.log.push({ t: 'guard', src: actor.uid, dst: t.uid });
    }
  }
  if (!ultimate) charge(actor, tuning.ultGainAct, tuning);
  if (!ultimate && actor.side === 'ally' && skill.cooldown > 0) actor.cooldowns[skillId] = skill.cooldown;
  if (actor.side === 'enemy') actor.patternStep += 1;
  advance(s, tuning);
  return s;
}

/**
 * Performs `skillId` for `actorUid` (must be `turnQueue[0]`). `targetUid` is
 * ignored (pass null) for 'allEnemies' and 'self' skills. Returns a new state;
 * a finished battle is returned unchanged. A target the hit leaves standing may
 * reflect; an attacker a reflect kills stops there (R33: the rest of an
 * all-enemies skill is not hit).
 * The ultimate gauge (spec 2026-12-20-battle-ultimate §1): an ally acting with a normal skill
 * gains `tuning.ultGainAct`; an ally taking damage (a reflect too) gains `ultGainHit`; both stop
 * at `ultMax`. `skillId` may be the actor's ultimate (`CharacterDef.ultimate`) when its gauge is
 * full: the action is logged as an `ultimate` event, the gauge empties, its cooldown is ignored.
 * @throws Error on wrong turn, foreign skill, skill on cooldown (allies), an ultimate whose gauge
 * is not full, or invalid target.
 */
export function act(
  state: BattleState, actorUid: string, skillId: string, targetUid: string | null,
  pack: ContentPack, rng: () => number, tuning: Tuning = defaultTuning,
): BattleState {
  return perform(state, actorUid, skillId, targetUid, pack, rng, tuning);
}

/**
 * Plays the current actor automatically. Enemies follow their pattern (cooldowns
 * ignored); allies use their ultimate when its gauge is full and `tuning.ultAuto` is on,
 * else the first usable damage skill on the lowest-hp enemy, else the first usable
 * skill, else pass (no gauge gain).
 */
export function autoAct(state: BattleState, pack: ContentPack, rng: () => number, tuning: Tuning = defaultTuning): BattleState {
  if (state.result !== 'ongoing') return state;
  const actor = unitOf(state, state.turnQueue[0]);
  if (actor.side === 'enemy') {
    const { skill, targets } = intentOf(state, actor.uid, pack);
    const sk = skillOf(pack, skill);
    return perform(state, actor.uid, skill, sk.target === 'allEnemies' ? null : targets[0] ?? null, pack, rng, tuning);
  }
  const ult = ultimateOf(actor, pack);
  const usable = skillsOf(actor, pack).map((id) => skillOf(pack, id)).filter((sk) => (actor.cooldowns[sk.id] ?? 0) === 0);
  const sk = tuning.ultAuto && ult !== null && canUltimate(state, actor.uid, pack, tuning)
    ? skillOf(pack, ult)
    : usable.find((x) => x.kind === 'damage') ?? usable[0];
  if (!sk) {
    const s = structuredClone(state);
    advance(s, tuning);
    return s;
  }
  const targets = pickTargets(state, actor, sk);
  return perform(state, actor.uid, sk.id, sk.target === 'allEnemies' ? null : targets[0] ?? null, pack, rng, tuning);
}
