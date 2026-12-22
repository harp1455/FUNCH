// AUTO: what the current actor does by itself. An enemy follows its pattern. An ally weighs every
// move he has — damage done, weaknesses struck, a break or a kill in reach, hp mended, a big attack
// to step in front of, the 열기 it costs — and takes the best (spec 2026-12-22-battle-break §6).
// The battle screen also aims a freshly armed skill with it (bestTarget). Pure: no Phaser.
import {
  act, alive, canRally, canUltimate, canUse, gathering, intentOf, isDown, lowest, passTurn, previewDamage, previewHit, rally, skillsOf, ultimateOf, unitOf,
  type BattleState, type Unit,
} from './battle';
import type { ContentPack, SkillDef } from './types';
import { defaultTuning, type Tuning } from './tuning';

/** How much AUTO thinks a thing is worth, in units of the actor's attack. */
const WORTH = {
  /** One 자세 taken, and the break it may lead to; stopping a gathered attack on top. */
  pip: 0.35, broken: 1.1, stop: 1.6,
  /** Bringing an enemy down. */
  kill: 1,
  /** One 열기: spent, or gained while there is room for it. */
  heat: 0.3,
  /** Keeping a teammate from falling. */
  save: 2.5,
};

/** The damage each ally would take from every enemy's next action, by uid, with the gathered attacks apart. */
function threats(s: BattleState, pack: ContentPack, tuning: Tuning): { from: Unit; to: Unit; damage: number; single: boolean }[] {
  return alive(s, 'enemy').filter((e) => !isDown(e)).flatMap((e) => {
    const { skill, targets } = intentOf(s, e.uid, pack);
    const sk = pack.skills[skill];
    if (sk.kind !== 'damage') return [];
    return targets.map((t) => ({ from: e, to: unitOf(s, t), damage: previewDamage(s, e.uid, t, skill, pack, tuning), single: sk.target === 'enemy' }));
  });
}

/** What `actor` using `skill` on `targets` is worth, in hp-like points. */
function worth(s: BattleState, actor: Unit, skill: SkillDef, targets: readonly string[], pack: ContentPack, tuning: Tuning): number {
  const atk = actor.stats.atk;
  const heat = skill.heat ?? 0;
  let v = heat < 0 ? heat * WORTH.heat * atk : Math.min(heat, s.heatMax - s.heat) * WORTH.heat * atk;
  if (skill.kind === 'damage') {
    for (const t of targets) {
      const dst = unitOf(s, t);
      const p = previewHit(s, actor.uid, t, skill.id, pack, tuning);
      v += Math.min(p.damage, dst.hp);
      if (p.kills) v += WORTH.kill * atk;
      else if (p.breaks) v += WORTH.broken * atk + (gathering(dst, pack) ? WORTH.stop * atk : 0);
      else v += p.pips * WORTH.pip * atk;
    }
    return v;
  }
  if (skill.kind === 'heal') {
    for (const t of targets) {
      const u = unitOf(s, t);
      const got = Math.min(u.stats.hp - u.hp, skill.power * atk);
      v += got * (u.hp * 2 <= u.stats.hp ? 1.5 : 0.6);
    }
    return v;
  }
  // A guard: what it would spare whom, a teammate's life above all.
  const coming = threats(s, pack, tuning);
  for (const h of coming) {
    const guarded = targets.includes(h.to.uid) && !h.to.guard;
    if (guarded) v += h.damage * 0.5 + (skill.counter ?? 0) * atk;
    else if (skill.cover && h.single && h.to.uid !== actor.uid) {
      const falls = h.damage >= h.to.hp;
      v += h.damage * 0.4 + (falls ? WORTH.save * atk : 0);
    }
  }
  return v;
}

/** The groups of targets `skill` can be aimed at from `actor`: one group per single target, or the one it has. */
function aims(s: BattleState, actor: Unit, skill: SkillDef): string[][] {
  if (skill.target === 'self') return [[actor.uid]];
  if (skill.target === 'allAllies') return [alive(s, 'ally').map((u) => u.uid)];
  if (skill.target === 'allEnemies') return [alive(s, 'enemy').map((u) => u.uid)];
  return alive(s, skill.target === 'ally' ? 'ally' : 'enemy').map((u) => [u.uid]);
}

/**
 * The best single target for ally `uid`'s `skillId` now, or null when it takes none (an
 * all-targets or self skill). The battle screen aims an armed skill with it.
 */
export function bestTarget(s: BattleState, uid: string, skillId: string, pack: ContentPack, tuning: Tuning = defaultTuning): string | null {
  const actor = unitOf(s, uid);
  const skill = pack.skills[skillId];
  if (skill.target !== 'enemy' && skill.target !== 'ally') return null;
  return best(aims(s, actor, skill), (t) => worth(s, actor, skill, t, pack, tuning))?.[0] ?? null;
}

/** The first of the best-scoring items. */
function best<T>(list: readonly T[], score: (x: T) => number): T | undefined {
  let top: T | undefined;
  let at = -Infinity;
  for (const x of list) {
    const v = score(x);
    if (v > at) [top, at] = [x, v];
  }
  return top;
}

/** What AUTO does with the current turn: a skill (and its one target, null when it takes none), 전원 협공, or nothing. */
export type AutoMove = { kind: 'act'; skill: string; target: string | null } | { kind: 'rally' } | { kind: 'pass' };

/**
 * AUTO's move for the current actor. An enemy follows its pattern (cooldowns ignored). An ally
 * calls 전원 협공 whenever it can (it costs no turn, so he is still to act after it); else, with
 * `tuning.ultAuto`, uses a full ultimate — on the enemy it does the most for; else the best move he
 * has (worth); with none usable he passes. The battle screen reads which blow to draw from it.
 * @example autoMove(state, pack) // { kind: 'act', skill: 'taeho_ram', target: 'e0' }
 */
export function autoMove(state: BattleState, pack: ContentPack, tuning: Tuning = defaultTuning): AutoMove {
  const actor = unitOf(state, state.turnQueue[0]);
  if (actor.side === 'enemy') {
    const { skill } = intentOf(state, actor.uid, pack);
    return { kind: 'act', skill, target: enemyTarget(state, actor, pack.skills[skill]) };
  }
  if (canRally(state)) return { kind: 'rally' };
  const ult = ultimateOf(actor, pack);
  const ids = tuning.ultAuto && ult !== null && canUltimate(state, actor.uid, pack, tuning)
    ? [ult]
    : skillsOf(actor, pack).filter((id) => canUse(state, actor.uid, id, pack));
  const move = best(
    ids.flatMap((id) => aims(state, actor, pack.skills[id]).map((targets) => ({ skill: pack.skills[id], targets }))),
    (m) => worth(state, actor, m.skill, m.targets, pack, tuning),
  );
  if (!move) return { kind: 'pass' };
  const single = move.skill.target === 'enemy' || move.skill.target === 'ally';
  return { kind: 'act', skill: move.skill.id, target: single ? move.targets[0] : null };
}

/** Plays the current actor automatically: autoMove, done. */
export function autoAct(state: BattleState, pack: ContentPack, rng: () => number, tuning: Tuning = defaultTuning): BattleState {
  if (state.result !== 'ongoing') return state;
  const move = autoMove(state, pack, tuning);
  if (move.kind === 'rally') return rally(state, pack, tuning);
  if (move.kind === 'pass') return passTurn(state, pack, tuning);
  return act(state, state.turnQueue[0], move.skill, move.target, pack, rng, tuning);
}

/** Whom an enemy's one-target skill is aimed at: the lowest-hp ally, or its own weakest for a heal (act lets a cover step in). */
export function enemyTarget(s: BattleState, actor: Unit, skill: SkillDef): string | null {
  if (skill.target === 'enemy') return lowest(alive(s, 'ally'), (u) => u.hp).uid;
  if (skill.target === 'ally') return lowest(alive(s, 'enemy'), (u) => u.hp / u.stats.hp).uid;
  return null;
}
