// The battle rules (spec docs/superpowers/specs/2026-12-22-battle-break-design.md): turns by speed,
// 약점 → 자세 → a broken enemy → 전원 협공, the team's 열기, and the enemy's gathered big attack with
// its 막기. Pure: every action returns a new state. AUTO's choices are in battleAuto.ts.
import type { AttackType, ContentPack, Element, Perks, SkillDef, StatBlock } from './types';
import { defaultTuning, type Tuning } from './tuning';

/**
 * A combatant. `patternStep` is the enemy's pattern pointer (0 for allies). `ult` is an ally's
 * ultimate gauge, 0..`tuning.ultMax` (always 0 for an enemy: enemies have no gauge).
 *
 * Enemies only: `posture` (자세) of `postureMax` is what weak hits take; at 0 it is `broken`, loses
 * its next `down` turns, then stands up with one more. `gathered`: its next skill is the big attack
 * it announced with a `charge` skill. `enraged`: it goes by its rage pattern.
 * Allies only: `skills`, `perks` and `resist` are what he has learned (core/growth.ts). `cover`:
 * until his next turn he takes the one-target attacks aimed at the others; `counter`: until then he
 * strikes attackers back with this much of his attack (either stance keeps his guard up).
 * `struck`, `endured`: the once-a-battle perks firstHit and endure are spent.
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
  posture: number;
  postureMax: number;
  broken: boolean;
  down: number;
  gathered: boolean;
  enraged: boolean;
  skills: string[];
  perks: Perks;
  resist: Partial<Record<Element, number>>;
  cover: boolean;
  counter: number;
  struck: boolean;
  /** How many falls he has stood up from (`endure` allows as many as its amount). */
  endured: number;
  /** Hits his opening guard still holds after the next one (`openGuard` beyond the first). */
  guardLeft: number;
};

/**
 * One logged battle event. `guard` events have dst = src. `amount` is the damage dealt to `dst`
 * (damage, reflect) or the hp it actually regained (heal: capped at max hp, so 0 on a full unit).
 * `ultimate` opens an action in which `src` uses its ultimate (its effects follow).
 *
 * The break rules' events:
 *   weak     `src`'s hit took `amount` 자세 from `dst` (after its damage event)
 *   break    `dst`'s 자세 ran out: it is broken
 *   down     `src`, broken, lost its turn;  recover  `src` stood up again
 *   charge   `src` gathers strength: its next skill is the big attack;  rage  `src` went wild
 *   cover    `src` stepped in for `dst` and takes the attack (before its damage event)
 *   block    `dst` met the big attack in time; `amount` 2 = perfectly, 1 = well enough
 *   counter  a guarding `src` struck back at `dst` for `amount`
 *   endure   `src` would have fallen and stayed up
 *   resist   `dst` shrugged part of `src`'s hit off: `element`, or his firstHit when absent
 *   rally    전원 협공 begins (`src` called it); its damage events follow, one per ally and broken enemy
 */
export type BattleEvent = {
  t: 'damage' | 'heal' | 'guard' | 'reflect' | 'crit' | 'defeat' | 'turn' | 'ultimate'
    | 'weak' | 'break' | 'down' | 'recover' | 'charge' | 'rage' | 'cover' | 'block' | 'counter' | 'endure' | 'rally' | 'resist';
  src: string;
  dst?: string;
  amount?: number;
  element?: Element;
};

/**
 * Full battle state. `turnQueue[0]` is the current actor. `heat` is the team's 열기, 0..`heatMax`.
 * `rally`: a break opened 전원 협공 and nobody has used it yet (canRally says if it can be used
 * now). `perks`: what the run's augments change for every ally (core/perks.ts).
 */
export type BattleState = {
  units: Unit[];
  turnQueue: string[];
  round: number;
  log: BattleEvent[];
  result: 'ongoing' | 'win' | 'lose';
  heat: number;
  heatMax: number;
  rally: boolean;
  perks: Perks;
};

/** How the player met a big attack (spec §2): in time, perfectly in time, or not at all. */
export type Block = 'miss' | 'good' | 'perfect';

/** The unit `uid`. @throws Error on an unknown uid. */
export const unitOf = (s: BattleState, uid: string): Unit => {
  const u = s.units.find((x) => x.uid === uid);
  if (!u) throw new Error(`unknown unit: ${uid}`);
  return u;
};
/** The living units (of one side), in unit order. */
export const alive = (s: BattleState, side?: Unit['side']): Unit[] =>
  s.units.filter((u) => u.hp > 0 && (side === undefined || u.side === side));
const skillOf = (pack: ContentPack, id: string): SkillDef => {
  const sk = pack.skills[id];
  if (!sk) throw new Error(`unknown skill: ${id}`);
  return sk;
};
/** The skill ids a unit acts with: a character's, or the pattern an enemy goes by now. */
export const skillsOf = (u: Unit, pack: ContentPack): string[] => {
  if (u.side === 'ally') return u.skills;
  const def = pack.enemies[u.defId];
  return u.enraged && def.rage ? def.rage.pattern : def.pattern;
};
/** True when enemy `u` will go wild as its next turn begins: hurt past its rage mark, and not wild yet. */
const aboutToRage = (u: Unit, pack: ContentPack): boolean => {
  const rage = u.side === 'enemy' ? pack.enemies[u.defId].rage : undefined;
  return rage !== undefined && !u.enraged && u.hp > 0 && u.hp <= u.stats.hp * rage.at;
};
/**
 * True when `u`'s next action is the big attack it gathered for. An enemy hurt past its rage mark
 * lets it go: its turn opens with the rage pattern instead.
 */
export const gathering = (u: Unit, pack: ContentPack): boolean => u.gathered && !aboutToRage(u, pack);
/** True while a broken enemy has a turn to lose; without one it stands up and acts on its next. */
export const isDown = (u: Unit): boolean => u.broken && u.down > 0;
/** A perk as it counts for ally `u`: the run's plus his own traits'. */
const perk = (s: BattleState, key: keyof Perks, u: Unit): number => (s.perks[key] ?? 0) + (u.perks[key] ?? 0);
/** A perk that reaches the team: the run's plus every standing ally's traits. */
const teamPerk = (s: BattleState, key: keyof Perks): number =>
  alive(s, 'ally').reduce((sum, u) => sum + (u.perks[key] ?? 0), s.perks[key] ?? 0);
/** An ally's ultimate skill id, or null (an enemy, or a character without one). */
export const ultimateOf = (u: Unit, pack: ContentPack): string | null =>
  u.side === 'ally' ? pack.characters[u.defId].ultimate ?? null : null;

/** Fills an ally's gauge by `by`, up to `tuning.ultMax`; an enemy has no gauge. */
function charge(u: Unit, by: number, tuning: Tuning): void {
  if (u.side === 'ally' && by > 0) u.ult = Math.min(tuning.ultMax, u.ult + by);
}

/** First unit (in unit order, so ties go to the lowest uid) minimizing `key`. */
export function lowest(list: Unit[], key: (u: Unit) => number): Unit {
  return list.reduce((best, u) => (key(u) < key(best) ? u : best));
}

/** Targets an enemy's skill would hit by itself (before anyone steps in: coverFor). */
function pickTargets(s: BattleState, actor: Unit, skill: SkillDef): string[] {
  if (skill.kind === 'damage') {
    const foes = alive(s, actor.side === 'ally' ? 'enemy' : 'ally');
    if (foes.length === 0) return [];
    return skill.target === 'allEnemies' ? foes.map((u) => u.uid) : [lowest(foes, (u) => u.hp).uid];
  }
  if (skill.target === 'ally') {
    return [lowest(alive(s, actor.side), (u) => u.hp / u.stats.hp).uid];
  }
  if (skill.target === 'allAllies') return alive(s, actor.side).map((u) => u.uid);
  return [actor.uid];
}

/** The ally who takes a one-target attack aimed at `target` for him, or null (`cover`). */
function coverFor(s: BattleState, target: Unit): Unit | null {
  return target.side === 'ally' && !target.cover ? alive(s, 'ally').find((u) => u.cover) ?? null : null;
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

/** The head of the queue takes its turn: a broken enemy stands up, a wounded one may go wild, a cover ends. */
function beginTurn(s: BattleState, pack: ContentPack, tuning: Tuning): void {
  const u = unitOf(s, s.turnQueue[0]);
  s.log.push({ t: 'turn', src: u.uid });
  for (const k of Object.keys(u.cooldowns)) u.cooldowns[k] = Math.max(0, u.cooldowns[k] - 1);
  if (u.cover || u.counter > 0) {
    u.cover = false;
    u.counter = 0;
    u.guard = false;
    u.guardLeft = 0;
  }
  if (u.side === 'ally') return;
  if (u.broken) {
    u.broken = false;
    u.postureMax += tuning.breakToughen;
    u.posture = u.postureMax;
    s.log.push({ t: 'recover', src: u.uid });
  }
  if (aboutToRage(u, pack)) {
    u.enraged = true;
    u.gathered = false;
    u.patternStep = 0;
    u.posture = u.postureMax;
    s.log.push({ t: 'rage', src: u.uid });
  }
}

/** Starts the next turn: skips the dead and the broken (each loses one), rolling the round over. */
function nextTurn(s: BattleState, pack: ContentPack, tuning: Tuning): void {
  for (;;) {
    s.turnQueue = s.turnQueue.filter((uid) => unitOf(s, uid).hp > 0);
    if (s.turnQueue.length === 0) {
      s.round += 1;
      if (s.round > tuning.battleRoundLimit) {
        s.result = 'lose';
        return;
      }
      s.turnQueue = rebuildQueue(s);
    }
    const u = unitOf(s, s.turnQueue[0]);
    if (!isDown(u)) return beginTurn(s, pack, tuning);
    u.down -= 1;
    s.log.push({ t: 'down', src: u.uid });
    s.turnQueue.shift();
  }
}

/**
 * Every living unit in the order it comes up: this round's queue, then the next round's order for
 * those who have had their turn. What the battle screen reads "다음 아군" from.
 */
export function comingUp(s: BattleState): string[] {
  return [...new Set([...s.turnQueue, ...rebuildQueue(s)])].filter((uid) => unitOf(s, uid).hp > 0);
}

/** Removes the finished actor and, unless the battle is over, starts the next turn. */
function advance(s: BattleState, pack: ContentPack, tuning: Tuning): void {
  s.turnQueue.shift();
  s.turnQueue = s.turnQueue.filter((uid) => unitOf(s, uid).hp > 0);
  checkResult(s);
  if (s.result === 'ongoing') nextTurn(s, pack, tuning);
}

/** True when `skill` is of a type enemy `dst` is weak to. */
function isWeak(dst: Unit, skill: SkillDef, pack: ContentPack): boolean {
  return dst.side === 'enemy' && skill.type !== undefined && (pack.enemies[dst.defId].weak ?? []).includes(skill.type);
}

const TYPE_PERK: Record<AttackType, keyof Perks> = { strike: 'strikeDmg', rush: 'rushDmg', grip: 'gripDmg' };

/**
 * What multiplies a hit. An ally's: a weakness, a broken target, the run's perks and his traits, all
 * added up. An enemy's: the team's `aura` takes some off.
 */
function bonusOf(s: BattleState, actor: Unit, dst: Unit, skill: SkillDef, pack: ContentPack, tuning: Tuning): number {
  if (actor.side !== 'ally') return Math.max(0, 1 - teamPerk(s, 'aura'));
  return 1
    + (isWeak(dst, skill, pack) ? tuning.weakBonus : 0)
    + (dst.broken ? tuning.brokenBonus + perk(s, 'downDmg', actor) : 0)
    + (skill.type ? perk(s, TYPE_PERK[skill.type], actor) : 0)
    + (ultimateOf(actor, pack) === skill.id ? perk(s, 'ultDmg', actor) : 0)
    + gritOf(s, actor);
}

/** What ally `u`'s `grit` adds to his damage now: all of it at half hp or less, else nothing. */
function gritOf(s: BattleState, u: Unit): number {
  return u.hp * 2 <= u.stats.hp ? perk(s, 'grit', u) : 0;
}

/** The share of `skill`'s damage ally `dst` does not take: his resistance to its element, and his firstHit. */
function shrug(s: BattleState, dst: Unit, skill: SkillDef): number {
  if (dst.side !== 'ally') return 0;
  const resist = skill.element ? dst.resist[skill.element] ?? 0 : 0;
  const first = dst.struck ? 0 : perk(s, 'firstHit', dst);
  return 1 - (1 - Math.min(1, resist)) * (1 - Math.min(1, first));
}

/** A damage skill's raw hit before guard: (power x atk (x the crit bonus, x bonusOf) - def), less what `dst` shrugs off. */
function rawDamage(s: BattleState, actor: Unit, dst: Unit, skill: SkillDef, crit: boolean, pack: ContentPack, tuning: Tuning): number {
  const bonus = bonusOf(s, actor, dst, skill, pack, tuning);
  const raw = skill.power * actor.stats.atk * (crit ? 1 + tuning.critMultiplier : 1) * bonus - dst.stats.def;
  return Math.round(Math.max(1, raw) * (1 - shrug(s, dst, skill)));
}

/** The 자세 a hit of `skill` takes from `dst`: from a weakness, or from anyone with `pierce`. */
function pipsOf(s: BattleState, actor: Unit, dst: Unit, skill: SkillDef, pack: ContentPack): number {
  if (dst.side !== 'enemy' || dst.postureMax <= 0 || dst.broken) return 0;
  if (!isWeak(dst, skill, pack) && !skill.pierce) return 0;
  return Math.min(dst.posture, (skill.breaks ?? 1) + perk(s, 'breaks', actor));
}

/** The amount a raw hit does to `dst`: at least 1, halved (at least 1) by a guard. */
function landed(raw: number, dst: Unit): number {
  const amount = Math.max(1, raw);
  return dst.guard ? Math.max(1, Math.round(amount / 2)) : amount;
}

/**
 * Applies damage to `dst` (guard halving and clearing — an ally in a stance keeps his — and a struck
 * ally's gauge gains `ultGainHit`). `cut` is the share a 막기 takes off. Returns the final amount.
 */
function hit(s: BattleState, src: Unit, dst: Unit, raw: number, tuning: Tuning, cut = 0): number {
  const amount = Math.max(1, Math.round(landed(raw, dst) * (1 - cut)));
  if (dst.guard && !dst.cover && dst.counter <= 0) {
    if (dst.guardLeft > 0) dst.guardLeft -= 1;
    else dst.guard = false;
  }
  const falls = amount >= dst.hp;
  dst.hp = Math.max(0, dst.hp - amount);
  s.log.push({ t: 'damage', src: src.uid, dst: dst.uid, amount });
  if (falls && dst.side === 'ally' && dst.endured < perk(s, 'endure', dst)) {
    dst.endured += 1;
    dst.hp = 1;
    s.log.push({ t: 'endure', src: dst.uid });
  }
  charge(dst, tuning.ultGainHit, tuning);
  return amount;
}

/** Logs the fall of a unit at 0 hp; an ally who brought an enemy down (`by`) gains his `killHeat`. */
function defeatCheck(s: BattleState, u: Unit, by: Unit): void {
  if (u.hp > 0) return;
  s.log.push({ t: 'defeat', src: u.uid });
  if (by.side === 'ally' && u.side === 'enemy') addHeat(s, perk(s, 'killHeat', by));
}

/** Takes `pips` 자세 from enemy `dst`; the last one breaks it: its guard and its gathered attack are gone. */
function takePosture(s: BattleState, src: Unit, dst: Unit, pips: number, tuning: Tuning): void {
  if (pips <= 0 || dst.hp <= 0 || dst.broken || dst.postureMax <= 0) return;
  dst.posture = Math.max(0, dst.posture - pips);
  s.log.push({ t: 'weak', src: src.uid, dst: dst.uid, amount: pips });
  if (dst.posture > 0) return;
  dst.broken = true;
  dst.down = tuning.brokenTurns;
  dst.guard = false;
  if (dst.gathered) {
    dst.gathered = false;
    dst.patternStep += 1;
  }
  s.log.push({ t: 'break', src: src.uid, dst: dst.uid });
  s.rally = true;
  addHeat(s, tuning.heatOnBreak + teamPerk(s, 'heatOnBreak'));
}

function addHeat(s: BattleState, by: number): void {
  s.heat = Math.max(0, Math.min(s.heatMax, s.heat + by));
}

/** `u` regains `amount` hp (what fits), logged as a heal from himself. */
function regain(s: BattleState, u: Unit, amount: number): void {
  const got = Math.min(u.stats.hp - u.hp, Math.round(amount));
  if (u.hp <= 0 || got <= 0) return;
  u.hp += got;
  s.log.push({ t: 'heal', src: u.uid, dst: u.uid, amount: got });
}

/** A unit's battle fields as a battle starts. */
const FRESH = {
  cooldowns: {}, guard: false, patternStep: 0, ult: 0,
  posture: 0, postureMax: 0, broken: false, down: 0, gathered: false, enraged: false,
  skills: [], perks: {}, resist: {}, cover: false, counter: 0, struck: false, endured: 0, guardLeft: 0,
};

/**
 * Starts a battle: allies `a0..` and enemies `e0..` in the given order, round 1.
 * An ally's `skills`, `perks` and `resist` are what he has learned (growth.ts battleKit); without
 * `skills` he acts with his character's starting ones. `perks` are the run's (perksOf). Both kinds
 * of perks set the team's 열기 and each ally's opening gauge and guard.
 * `hp` defaults to `stats.hp`; `ult` (a gauge carried in from the run) to 0, kept within 0..`tuning.ultMax`.
 * @throws Error unless there are 1 to `tuning.partyMax` allies; on unknown character or enemy ids.
 */
export function startBattle(
  allies: {
    defId: string; stats: StatBlock; hp?: number; ult?: number;
    skills?: string[]; perks?: Perks; resist?: Partial<Record<Element, number>>;
  }[],
  enemyIds: string[],
  pack: ContentPack,
  _rng: () => number,
  tuning: Tuning = defaultTuning,
  perks: Perks = {},
): BattleState {
  if (allies.length < 1 || allies.length > tuning.partyMax) throw new Error(`allies must be 1-${tuning.partyMax}, got ${allies.length}`);
  const units: Unit[] = [];
  allies.forEach((a, i) => {
    const opening = (perks.openGuard ?? 0) + (a.perks?.openGuard ?? 0);
    if (!pack.characters[a.defId]) throw new Error(`unknown character: ${a.defId}`);
    units.push({
      ...structuredClone(FRESH),
      uid: `a${i}`, defId: a.defId, side: 'ally', stats: { ...a.stats },
      hp: a.hp ?? a.stats.hp,
      skills: [...(a.skills ?? pack.characters[a.defId].skills)], perks: { ...a.perks }, resist: { ...a.resist },
      guard: opening > 0,
      guardLeft: Math.max(0, opening - 1),
      ult: Math.max(0, Math.min(tuning.ultMax, (a.ult ?? 0) + (perks.ultStart ?? 0) + (a.perks?.ultStart ?? 0))),
    });
  });
  enemyIds.forEach((id, i) => {
    const e = pack.enemies[id];
    if (!e) throw new Error(`unknown enemy: ${id}`);
    units.push({
      ...structuredClone(FRESH),
      uid: `e${i}`, defId: id, side: 'enemy', stats: { ...e.base },
      hp: e.base.hp, posture: e.posture ?? 0, postureMax: e.posture ?? 0,
    });
  });
  const s: BattleState = {
    units, turnQueue: [], round: 1, log: [], result: 'ongoing', heat: 0, heatMax: 0, rally: false, perks: { ...perks },
  };
  s.heatMax = tuning.heatMax + teamPerk(s, 'heatMax');
  s.heat = Math.min(s.heatMax, tuning.heatStart + teamPerk(s, 'heatStart'));
  checkResult(s);
  if (s.result === 'ongoing') {
    s.turnQueue = rebuildQueue(s);
    beginTurn(s, pack, tuning);
  }
  return s;
}

/**
 * Preview of an enemy's next action: its next pattern skill and the targets it would hit in the
 * current state, a covering ally in place of the one aimed at. Same targeting as battleAuto.ts. An
 * enemy about to go wild (aboutToRage) is read as already wild.
 * @throws Error on a non-enemy uid.
 */
export function intentOf(s: BattleState, enemyUid: string, pack: ContentPack): { skill: string; targets: string[] } {
  const u = unitOf(s, enemyUid);
  if (u.side !== 'enemy') throw new Error(`not an enemy: ${enemyUid}`);
  const wild = aboutToRage(u, pack);
  const pattern = wild ? pack.enemies[u.defId].rage!.pattern : skillsOf(u, pack);
  const skill = pattern[(wild ? 0 : u.patternStep) % pattern.length];
  const sk = skillOf(pack, skill);
  const targets = pickTargets(s, u, sk);
  if (sk.kind === 'damage' && sk.target === 'enemy') {
    return { skill, targets: targets.map((t) => coverFor(s, unitOf(s, t))?.uid ?? t) };
  }
  return { skill, targets };
}

/**
 * What `skillId` from `actorUid` would do to `targetUid` now (no crit): its damage, whether it
 * strikes a weakness, the 자세 it takes, and whether it breaks or kills. What the battle screen
 * shows on the armed skill's target.
 * @throws Error on an unknown unit or skill.
 */
export function previewHit(
  s: BattleState, actorUid: string, targetUid: string, skillId: string, pack: ContentPack, tuning: Tuning = defaultTuning,
): { damage: number; weak: boolean; pips: number; breaks: boolean; kills: boolean } {
  const [actor, dst, skill] = [unitOf(s, actorUid), unitOf(s, targetUid), skillOf(pack, skillId)];
  const damage = landed(rawDamage(s, actor, dst, skill, false, pack, tuning), dst);
  const pips = pipsOf(s, actor, dst, skill, pack);
  return { damage, weak: isWeak(dst, skill, pack), pips, breaks: pips > 0 && pips >= dst.posture, kills: damage >= dst.hp };
}

/** True when ally `uid` can use the normal skill `skillId` now: off cooldown, and the team has the 열기 it costs. */
export function canUse(s: BattleState, uid: string, skillId: string, pack: ContentPack): boolean {
  return (unitOf(s, uid).cooldowns[skillId] ?? 0) === 0 && s.heat + Math.min(0, skillOf(pack, skillId).heat ?? 0) >= 0;
}

/** True when 전원 협공 can be called now: on an ally's turn, after a break, while a broken enemy stands. */
export function canRally(s: BattleState): boolean {
  return s.result === 'ongoing' && s.rally && unitOf(s, s.turnQueue[0]).side === 'ally' && alive(s, 'enemy').some((u) => u.broken);
}

/**
 * The damage `skillId` from `actorUid` would do to `targetUid` now, without a crit or a
 * reflect: the same rule as the hit itself (rawDamage, at least 1, halved by a guard).
 * What an enemy intent badge shows (docs/ui/ui-direction.md §3.8).
 * @throws Error on an unknown unit or skill.
 */
export function previewDamage(
  s: BattleState, actorUid: string, targetUid: string, skillId: string, pack: ContentPack, tuning: Tuning = defaultTuning,
): number {
  return previewHit(s, actorUid, targetUid, skillId, pack, tuning).damage;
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
  pack: ContentPack, rng: () => number, tuning: Tuning, block: Block,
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
  if (!ultimate && actor.side === 'ally') {
    if ((actor.cooldowns[skillId] ?? 0) > 0) throw new Error(`${skillId} is on cooldown`);
    if (!canUse(s, actorUid, skillId, pack)) throw new Error(`${skillId} needs ${-(skill.heat ?? 0)} heat, the team has ${s.heat}`);
  }

  let targets: Unit[];
  let stepped: Unit | null = null;
  if (skill.target === 'allEnemies') targets = alive(s, actor.side === 'ally' ? 'enemy' : 'ally');
  else if (skill.target === 'allAllies') targets = alive(s, actor.side);
  else if (skill.target === 'self') targets = [actor];
  else {
    if (targetUid === null) throw new Error('target required');
    let t = unitOf(s, targetUid);
    const want = skill.target === 'enemy' ? (actor.side === 'ally' ? 'enemy' : 'ally') : actor.side;
    if (t.hp <= 0 || t.side !== want) throw new Error(`invalid target ${targetUid}`);
    const cover = skill.kind === 'damage' ? coverFor(s, t) : null;
    if (cover) {
      s.log.push({ t: 'cover', src: cover.uid, dst: t.uid });
      t = stepped = cover;
    }
    targets = [t];
  }

  // The gathered attack is this one: whatever breaks the actor from here on cancels nothing more.
  const big = actor.gathered;
  actor.gathered = false;
  const met: Block = big && skill.kind === 'damage' ? block : 'miss';
  const cut = met === 'perfect' ? tuning.blockPerfect : met === 'good' ? tuning.blockGood : 0;

  if (ultimate) {
    // The gauge is spent as the ultimate starts: damage taken during it (a reflect) fills it again.
    s.log.push({ t: 'ultimate', src: actor.uid });
    actor.ult = 0;
  } else if (actor.side === 'ally') addHeat(s, skill.heat ?? 0);
  let dealtAll = 0;
  let dealtBroken = 0;
  for (const t of targets) {
    if (skill.kind === 'damage') {
      const crit = rng() < actor.stats.crit;
      const pips = pipsOf(s, actor, t, skill, pack);
      const wasBroken = t.broken;
      const wasGuarding = t.guard;
      const raw = rawDamage(s, actor, t, skill, crit, pack, tuning);
      const shrugged = shrug(s, t, skill) > 0;
      const dealt = hit(s, actor, t, raw, tuning, cut);
      dealtAll += dealt;
      if (wasBroken) dealtBroken += dealt;
      if (crit) s.log.push({ t: 'crit', src: actor.uid, dst: t.uid });
      if (shrugged) {
        const element = skill.element && t.resist[skill.element] ? skill.element : undefined;
        s.log.push({ t: 'resist', src: actor.uid, dst: t.uid, ...(element && { element }) });
      }
      t.struck = true;
      if (met !== 'miss') s.log.push({ t: 'block', src: actor.uid, dst: t.uid, amount: met === 'perfect' ? 2 : 1 });
      defeatCheck(s, t, actor);
      takePosture(s, actor, t, pips, tuning);
      // The reflect roll is always drawn (the stream stays the same), but only a target still
      // standing reflects: a unit the hit killed does nothing (R31), so the last ally falling can
      // never win the battle by reflecting into the last enemy. A broken enemy reflects nothing.
      const reflects = rng() < t.stats.reflect;
      if (reflects && t.hp > 0 && actor.hp > 0 && !t.broken) {
        strikeBack(s, t, actor, Math.round(dealt * tuning.reflectRatio), 'reflect', tuning);
      }
      const counter = perk(s, 'counter', t) + t.counter;
      if (counter > 0 && t.side === 'ally' && wasGuarding && t.hp > 0 && actor.hp > 0) {
        strikeBack(s, t, actor, Math.round(counter * t.stats.atk - actor.stats.def), 'counter', tuning);
      }
      // An attacker struck down stops (R33): the rest of an all-enemies skill misses.
      if (actor.hp === 0) break;
    } else if (skill.kind === 'heal') {
      // The event carries the hp actually restored (R27): a heal past max hp reports only what fit.
      const before = t.hp;
      t.hp = Math.min(t.stats.hp, t.hp + Math.round(skill.power * actor.stats.atk * (1 + perk(s, 'mend', actor))));
      s.log.push({ t: 'heal', src: actor.uid, dst: t.uid, amount: t.hp - before });
    } else if (skill.kind === 'charge') {
      actor.gathered = true;
      s.log.push({ t: 'charge', src: actor.uid });
    } else {
      t.guard = true;
      if (t.side === 'ally') {
        // A guard given by a teammate adds to the stance he keeps, never takes from it.
        if (skill.cover) t.cover = true;
        t.counter = Math.max(t.counter, skill.counter ?? 0);
      }
      s.log.push({ t: 'guard', src: actor.uid, dst: t.uid });
    }
  }
  // The one who stepped in mends after the blow, so a cover at full hp gets his share too.
  if (stepped) regain(s, stepped, stepped.stats.hp * perk(s, 'coverHeal', stepped));
  if (actor.side === 'ally') regain(s, actor, dealtAll * (skill.drain ?? 0) + dealtBroken * perk(s, 'leech', actor));
  if (met === 'perfect') {
    addHeat(s, tuning.blockHeat);
    takePosture(s, alive(s, 'ally')[0] ?? actor, actor, tuning.blockBreaks, tuning);
  }
  if (!ultimate) charge(actor, tuning.ultGainAct + perk(s, 'ultGain', actor), tuning);
  if (!ultimate && actor.side === 'ally' && skill.cooldown > 0) actor.cooldowns[skillId] = skill.cooldown;
  if (actor.side === 'enemy') actor.patternStep += 1;
  advance(s, pack, tuning);
  return s;
}

/** `from` strikes the attacker `to` back for `amount` (at least 1): a reflect or a counter. */
function strikeBack(s: BattleState, from: Unit, to: Unit, amount: number, t: 'reflect' | 'counter', tuning: Tuning): void {
  const back = Math.max(1, amount);
  to.hp = Math.max(0, to.hp - back);
  s.log.push({ t, src: from.uid, dst: to.uid, amount: back });
  charge(to, tuning.ultGainHit, tuning);
  defeatCheck(s, to, from);
}

/**
 * 전원 협공 (spec §1): every living ally strikes every broken enemy once (`rallyPower` x his attack,
 * with the broken bonus; no crit, no reflect, no dice). It costs no turn: the same ally is still
 * to act afterwards. One per break.
 * @throws Error when it cannot be called (canRally).
 */
export function rally(state: BattleState, pack: ContentPack, tuning: Tuning = defaultTuning): BattleState {
  if (!canRally(state)) throw new Error('no rally to call');
  const s = structuredClone(state);
  s.rally = false;
  s.log.push({ t: 'rally', src: s.turnQueue[0] });
  for (const e of alive(s, 'enemy').filter((u) => u.broken)) {
    for (const a of alive(s, 'ally')) {
      if (e.hp <= 0) break;
      const bonus = 1 + tuning.brokenBonus + perk(s, 'downDmg', a) + perk(s, 'rallyDmg', a) + gritOf(s, a);
      const dealt = hit(s, a, e, Math.round(tuning.rallyPower * a.stats.atk * bonus - e.stats.def), tuning);
      defeatCheck(s, e, a);
      regain(s, a, dealt * perk(s, 'leech', a));
    }
  }
  s.turnQueue = s.turnQueue.filter((uid) => unitOf(s, uid).hp > 0);
  checkResult(s);
  return s;
}

/** The current actor does nothing: its turn ends (no gauge, no 열기). */
export function passTurn(state: BattleState, pack: ContentPack, tuning: Tuning = defaultTuning): BattleState {
  if (state.result !== 'ongoing') return state;
  const s = structuredClone(state);
  advance(s, pack, tuning);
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
 * `block` is how the player met the attack; it counts only for the big attack an enemy gathered for.
 * @throws Error on wrong turn, foreign skill, skill on cooldown or short of 열기 (allies), an
 * ultimate whose gauge is not full, or invalid target.
 */
export function act(
  state: BattleState, actorUid: string, skillId: string, targetUid: string | null,
  pack: ContentPack, rng: () => number, tuning: Tuning = defaultTuning, block: Block = 'miss',
): BattleState {
  return perform(state, actorUid, skillId, targetUid, pack, rng, tuning, block);
}
