// Vitest: the ultimate gauge (docs/superpowers/specs/2026-12-20-battle-ultimate.md §1). An ally's
// gauge fills when it acts (ultGainAct) and when it takes damage (ultGainHit), stops at ultMax,
// and empties when the ultimate is used; the ultimate is used only on a full gauge, on the ally's
// own turn; AUTO uses it first when ultAuto is on. Enemies have no gauge. The test pack (the frozen
// fixture pack) gets an ultimate for kai and ren (the shipped pack's own ultimates are checked in content.test.ts).
import { describe, expect, it } from 'vitest';
import { act, canUltimate, startBattle, type BattleState } from '../../../src/core/battle';
import { autoAct } from '../../../src/core/battleAuto';
import { loadTestPack } from '../fixtures/pack';
import { makeRng } from '../../../src/core/rng';
import { defaultTuning, type Tuning } from '../../../src/core/tuning';
import type { ContentPack, StatBlock } from '../../../src/core/types';

/** The fixture pack plus test ultimates: kai's hits one enemy hard (cooldown 3, ignored), ren's hits every enemy. */
function ultPack(): ContentPack {
  const p = structuredClone(loadTestPack());
  p.skills.t_kai_ult = { id: 't_kai_ult', name: '[시험 필살 1]', target: 'enemy', power: 3, kind: 'damage', cooldown: 3 };
  p.skills.t_ren_ult = { id: 't_ren_ult', name: '[시험 필살 2]', target: 'allEnemies', power: 2, kind: 'damage', cooldown: 0 };
  p.characters.kai.ultimate = 't_kai_ult';
  p.characters.ren.ultimate = 't_ren_ult';
  delete p.characters.doyun.ultimate;
  return p;
}

const pack = ultPack();
/** Gauge knobs fixed here so the checks read as numbers (the shipped values are checked in tuning.test.ts). */
const tuning: Tuning = { ...defaultTuning, ultMax: 100, ultGainAct: 25, ultGainHit: 10, ultAuto: true };
const ally = (defId: string, over: Partial<StatBlock> = {}, extra: { hp?: number; ult?: number } = {}) => ({
  defId, stats: { ...pack.characters[defId].base, crit: 0, ...over }, ...extra,
});
const ultOf = (s: BattleState, uid: string): number => s.units.find(u => u.uid === uid)!.ult;
const hpOf = (s: BattleState, uid: string): number => s.units.find(u => u.uid === uid)!.hp;

describe('ultimate gauge: filling', () => {
  it('starts at 0 for allies and enemies, or at a carried value clamped to 0..ultMax', () => {
    const s = startBattle([ally('kai'), ally('ren', {}, { ult: 60 }), ally('doyun', {}, { ult: 250 }), ally('haru', {}, { ult: -5 })], ['slime'], pack, makeRng(1), tuning);
    expect(s.units.map(u => [u.uid, u.ult])).toEqual([['a0', 0], ['a1', 60], ['a2', 100], ['a3', 0], ['e0', 0]]);
  });

  it('adds ultGainAct when an ally acts, a guard included', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai'), ally('haru', { spd: 1 })], ['slime'], pack, rng, tuning);
    expect(s.turnQueue[0]).toBe('a0');
    s = act(s, 'a0', 'kai_strike', 'e0', pack, rng, tuning);
    expect(ultOf(s, 'a0')).toBe(25);
    s = autoAct(s, pack, rng, tuning); // the slime bites (kai or haru)
    s = act(s, 'a1', 'haru_heal', 'a1', pack, rng, tuning);
    expect(ultOf(s, 'a1')).toBe(25 + (s.log.some(e => e.t === 'damage' && e.dst === 'a1') ? 10 : 0));
    s = act(s, 'a0', 'kai_guard', null, pack, rng, tuning);
    expect(ultOf(s, 'a0')).toBe(50 + (s.log.some(e => e.t === 'damage' && e.dst === 'a0') ? 10 : 0));
  });

  it('adds ultGainHit when an ally takes damage, and nothing for a heal or a guard it receives', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai', { spd: 1 })], ['slime'], pack, rng, tuning);
    expect(s.turnQueue[0]).toBe('e0');
    s = autoAct(s, pack, rng, tuning);
    expect(s.log.some(e => e.t === 'damage' && e.dst === 'a0' && (e.amount ?? 0) > 0)).toBe(true);
    expect(ultOf(s, 'a0')).toBe(10);
    // ren heals kai: the healed ally gains nothing, the healer gains ultGainAct.
    const h = startBattle([ally('kai', {}, { hp: 50, ult: 30 }), ally('ren')], ['slime'], pack, makeRng(1), tuning);
    expect(h.turnQueue[0]).toBe('a1');
    const healed = act(h, 'a1', 'ren_heal', 'a0', pack, makeRng(1), tuning);
    expect([ultOf(healed, 'a0'), ultOf(healed, 'a1')]).toEqual([30, 25]);
  });

  it('counts reflected damage taken by the attacking ally as a hit', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai')], ['brute'], pack, rng, tuning);
    s = structuredClone(s);
    s.units[1].stats.reflect = 1;
    s = act(s, 'a0', 'kai_strike', 'e0', pack, rng, tuning);
    expect(s.log.some(e => e.t === 'reflect' && e.dst === 'a0')).toBe(true);
    expect(ultOf(s, 'a0')).toBe(25 + 10);
  });

  it('stops at ultMax', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai', {}, { ult: 95 })], ['brute'], pack, rng, tuning);
    s = act(s, 'a0', 'kai_strike', 'e0', pack, rng, tuning);
    expect(ultOf(s, 'a0')).toBe(100);
  });

  it('gives enemies no gauge, whatever they do or take', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai')], ['brute'], pack, rng, tuning);
    for (let i = 0; i < 6 && s.result === 'ongoing'; i++) s = autoAct(s, pack, rng, { ...tuning, ultAuto: false });
    expect(ultOf(s, 'e0')).toBe(0);
  });

  it('keeps a fallen ally gauge as it was (the hit that felled it counts; nothing resets it)', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai', { spd: 1 }, { hp: 1, ult: 40 }), ally('ren', { spd: 2 })], ['slime'], pack, rng, tuning);
    expect(s.turnQueue[0]).toBe('e0');
    s = autoAct(s, pack, rng, tuning); // the slime aims at the lowest hp: kai at 1 hp falls
    expect(hpOf(s, 'a0')).toBe(0);
    expect(s.result).toBe('ongoing');
    expect(ultOf(s, 'a0')).toBe(50);
  });

  it('never draws on the rng: with ultAuto off the fight is the same with or without gains', () => {
    const play = (t: Tuning) => {
      const rng = makeRng(42);
      let s = startBattle([ally('kai', { crit: 0.3 }), ally('ren', { crit: 0.3 })], ['wolf', 'goblin'], pack, rng, t);
      for (let i = 0; i < 200 && s.result === 'ongoing'; i++) s = autoAct(s, pack, rng, t);
      return s;
    };
    const off = { ...tuning, ultAuto: false };
    const a = play(off), b = play({ ...off, ultGainAct: 0, ultGainHit: 0 });
    expect(a.log).toEqual(b.log);
    expect(a.units.find(u => u.uid === 'a0')!.ult).toBeGreaterThan(0);
  });
});

describe('ultimate gauge: using the ultimate', () => {
  it('is used on a full gauge on the ally own turn: its hit lands, the gauge empties, the skill cooldown is ignored', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai', {}, { ult: 100 })], ['brute'], pack, rng, tuning);
    expect(canUltimate(s, 'a0', pack, tuning)).toBe(true);
    const from = s.log.length;
    s = act(s, 'a0', 't_kai_ult', 'e0', pack, rng, tuning);
    const events = s.log.slice(from);
    expect(events[0]).toEqual({ t: 'ultimate', src: 'a0' });
    const dmg = events.find(e => e.t === 'damage' && e.src === 'a0')!;
    const brute = pack.enemies.brute.base;
    expect(dmg).toMatchObject({ dst: 'e0', amount: 3 * pack.characters.kai.base.atk - brute.def });
    expect(ultOf(s, 'a0')).toBe(0);
    expect(s.units[0].cooldowns.t_kai_ult ?? 0).toBe(0);
    expect(canUltimate(s, 'a0', pack, tuning)).toBe(false);
  });

  it('an all-enemies ultimate hits every enemy with no target given', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('ren', {}, { ult: 100 })], ['wolf', 'goblin'], pack, rng, tuning);
    expect(s.turnQueue[0]).toBe('a0'); // ren and the wolf tie on speed: the ally goes first
    const from = s.log.length;
    s = act(s, 'a0', 't_ren_ult', null, pack, rng, tuning);
    expect(s.log.slice(from).filter(e => e.t === 'damage' && e.src === 'a0').map(e => e.dst)).toEqual(['e0', 'e1']);
  });

  it('throws when the gauge is not full; the state is untouched', () => {
    const rng = makeRng(1);
    const s = startBattle([ally('kai', {}, { ult: 99 })], ['brute'], pack, rng, tuning);
    const snap = JSON.stringify(s);
    expect(canUltimate(s, 'a0', pack, tuning)).toBe(false);
    expect(() => act(s, 'a0', 't_kai_ult', 'e0', pack, rng, tuning)).toThrow(/not charged/);
    expect(JSON.stringify(s)).toBe(snap);
  });

  it('throws for another character ultimate, a skill that is neither, and out of turn', () => {
    const rng = makeRng(1);
    const s = startBattle([ally('kai', {}, { ult: 100 }), ally('doyun', { spd: 1 }, { ult: 100 })], ['brute'], pack, rng, tuning);
    expect(s.turnQueue[0]).toBe('a0');
    expect(() => act(s, 'a0', 't_ren_ult', null, pack, rng, tuning)).toThrow(/has no skill/);
    expect(() => act(s, 'a0', 'e_smash', 'e0', pack, rng, tuning)).toThrow(/has no skill/);
    expect(() => act(s, 'a1', 'doyun_strike', 'e0', pack, rng, tuning)).toThrow(/turn/);
    // doyun has no ultimate (R5): never usable, whatever the gauge says.
    expect(canUltimate(s, 'a1', pack, tuning)).toBe(false);
  });

  it('checks the target like any skill of its kind', () => {
    const rng = makeRng(1);
    const s = startBattle([ally('kai', {}, { ult: 100 })], ['brute'], pack, rng, tuning);
    expect(() => act(s, 'a0', 't_kai_ult', null, pack, rng, tuning)).toThrow(/target required/);
    expect(() => act(s, 'a0', 't_kai_ult', 'a0', pack, rng, tuning)).toThrow(/invalid target/);
  });

  it('counts reflected damage taken during the ultimate after the gauge empties', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai', {}, { ult: 100 })], ['brute'], pack, rng, tuning);
    s = structuredClone(s);
    s.units[1].stats.reflect = 1;
    s = act(s, 'a0', 't_kai_ult', 'e0', pack, rng, tuning);
    expect(s.log.some(e => e.t === 'reflect' && e.dst === 'a0')).toBe(true);
    expect(ultOf(s, 'a0')).toBe(10);
  });
});

describe('ultimate gauge: AUTO', () => {
  it('uses the ultimate first when the gauge is full and ultAuto is on, aimed by the usual targeting', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai', {}, { ult: 100 })], ['slime', 'brute'], pack, rng, tuning);
    while (s.turnQueue[0] !== 'a0') s = autoAct(s, pack, rng, tuning);
    const from = s.log.length;
    s = autoAct(s, pack, rng, tuning);
    const events = s.log.slice(from);
    expect(events[0]).toEqual({ t: 'ultimate', src: 'a0' });
    // pickTargets: the lowest-hp enemy (the slime).
    expect(events.find(e => e.t === 'damage' && e.src === 'a0')?.dst).toBe('e0');
    expect(ultOf(s, 'a0')).toBe(0);
  });

  it('keeps to the normal skills with ultAuto off, or for an ally without an ultimate', () => {
    const rng = makeRng(1);
    const off = { ...tuning, ultAuto: false };
    let s = startBattle([ally('kai', {}, { ult: 100 })], ['brute'], pack, rng, off);
    s = autoAct(s, pack, rng, off);
    expect(s.log.some(e => e.t === 'ultimate')).toBe(false);
    expect(ultOf(s, 'a0')).toBe(100);
    let d = startBattle([ally('doyun', {}, { ult: 100 })], ['brute'], pack, makeRng(1), tuning);
    while (d.turnQueue[0] !== 'a0') d = autoAct(d, pack, makeRng(1), tuning);
    d = autoAct(d, pack, makeRng(1), tuning);
    expect(d.log.some(e => e.t === 'ultimate')).toBe(false);
  });

  it('plays a whole battle on AUTO with ultimates and ends it', () => {
    const rng = makeRng(3);
    let s = startBattle([ally('kai'), ally('ren')], ['wolf', 'goblin'], pack, rng, tuning);
    for (let i = 0; i < 200 && s.result === 'ongoing'; i++) s = autoAct(s, pack, rng, tuning);
    expect(s.result).not.toBe('ongoing');
    expect(s.log.filter(e => e.t === 'ultimate').length).toBeGreaterThan(0);
  });
});
