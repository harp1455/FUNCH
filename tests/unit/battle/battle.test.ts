import { describe, it, expect } from 'vitest';
import { makeRng } from '../../../src/core/rng';
import { loadTestPack } from '../fixtures/pack';
import { defaultTuning } from '../../../src/core/tuning';
import { startBattle, act, intentOf } from '../../../src/core/battle';
import { autoAct } from '../../../src/core/battleAuto';
import type { BattleState } from '../../../src/core/battle';
import type { StatBlock } from '../../../src/core/types';

const pack = loadTestPack();
const ally = (defId: string, over: Partial<StatBlock> = {}) => ({
  defId,
  stats: { ...pack.characters[defId].base, ...over },
});
const run = (s: BattleState, rng: () => number, tuning = defaultTuning, max = 200) => {
  let n = 0;
  while (s.result === 'ongoing' && n++ < max) s = autoAct(s, pack, rng, tuning);
  return { s, n };
};

describe('rng', () => {
  it('is deterministic per seed and within [0,1)', () => {
    const a = makeRng(7), b = makeRng(7);
    for (let i = 0; i < 50; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('battle', () => {
  it('same seed twice gives identical logs', () => {
    const go = () => {
      const rng = makeRng(42);
      return run(startBattle([ally('kai'), ally('ren')], ['wolf', 'goblin'], pack, rng), rng).s;
    };
    expect(go().log).toEqual(go().log);
  });

  it('higher spd acts first', () => {
    const rng = makeRng(1);
    const s = startBattle([ally('kai'), ally('haru')], ['wolf'], pack, rng);
    expect(s.turnQueue).toEqual(['a1', 'e0', 'a0']);
    expect(s.log[0]).toMatchObject({ t: 'turn', src: 'a1' });
  });

  it('1 ally vs 1 enemy ends within 200 autoAct calls', () => {
    const rng = makeRng(3);
    const { s, n } = run(startBattle([ally('kai')], ['brute'], pack, rng), rng);
    expect(s.result).not.toBe('ongoing');
    expect(n).toBeLessThanOrEqual(200);
  });

  it('rejects bad rosters', () => {
    const rng = makeRng(1);
    const six = ['kai', 'ren', 'doyun', 'haru', 'jin', 'kai'].map((d) => ally(d));
    expect(() => startBattle(six, ['slime'], pack, rng)).toThrow();
    expect(() => startBattle([], ['slime'], pack, rng)).toThrow();
    expect(() => startBattle([ally('kai')], ['nope'], pack, rng)).toThrow();
    expect(() => startBattle([{ defId: 'nope', stats: ally('kai').stats }], ['slime'], pack, rng)).toThrow();
  });

  it('accepts an optional starting hp', () => {
    const s = startBattle([{ ...ally('kai'), hp: 5 }], ['slime'], pack, makeRng(1));
    expect(s.units[0].hp).toBe(5);
  });

  it('guard halves the next hit and then clears', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai', { def: 0, crit: 0 })], ['slime'], pack, rng);
    s = act(s, 'a0', 'kai_guard', null, pack, rng);
    expect(s.units[0].guard).toBe(true);
    const slime = pack.enemies.slime.base;
    const raw = Math.max(1, Math.round(pack.skills.e_bite.power * slime.atk));
    s = autoAct(s, pack, rng);
    const hit = s.log.find((e) => e.t === 'damage' && e.src === 'e0');
    expect(hit?.amount).toBe(Math.max(1, Math.round(raw / 2)));
    expect(s.units[0].guard).toBe(false);
  });

  it('reflect=1 returns damage to the attacker', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai', { reflect: 1, crit: 0 })], ['slime'], pack, rng);
    s = act(s, 'a0', 'kai_strike', 'e0', pack, rng);
    s = autoAct(s, pack, rng);
    expect(s.log.some((e) => e.t === 'reflect' && e.src === 'a0' && e.dst === 'e0')).toBe(true);
  });

  it('a unit killed by the hit does not reflect it (R31: the dead do nothing)', () => {
    const rng = makeRng(1);
    let s = startBattle([{ ...ally('kai', { reflect: 1, crit: 0 }), hp: 1 }], ['slime'], pack, rng);
    s = act(s, 'a0', 'kai_guard', null, pack, rng); // kai is faster; the slime's bite comes next
    const slimeHp = s.units[1].hp;
    s = autoAct(s, pack, rng);
    expect(s.units[0].hp).toBe(0);
    expect(s.log.some((e) => e.t === 'reflect')).toBe(false);
    expect(s.units[1].hp).toBe(slimeHp);
    expect(s.result).toBe('lose');
  });

  it('the last ally falling never wins the battle by reflecting into the last enemy (R31)', () => {
    const rng = makeRng(1);
    let s = startBattle([{ ...ally('kai', { reflect: 1, crit: 0 }), hp: 1 }], ['slime'], pack, rng);
    s = act(s, 'a0', 'kai_guard', null, pack, rng);
    s = structuredClone(s);
    s.units[1].hp = 1; // one reflected point would finish the slime
    s = autoAct(s, pack, rng);
    expect(s.result).toBe('lose');
    expect(s.units[1].hp).toBe(1);
  });

  it('an enemy killed by the hit does not reflect it either', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai', { crit: 0 })], ['slime'], pack, rng);
    s = structuredClone(s);
    s.units[1].hp = 1;
    s.units[1].stats.reflect = 1;
    s = act(s, 'a0', 'kai_strike', 'e0', pack, rng);
    expect(s.units[1].hp).toBe(0);
    expect(s.log.some((e) => e.t === 'reflect')).toBe(false);
    expect(s.result).toBe('win');
  });

  it('an attacker killed by a reflect stops: the rest of an all-enemies skill does not land (R33)', () => {
    const allSlimes = { ...pack, skills: { ...pack.skills, kai_strike: { ...pack.skills.kai_strike, target: 'allEnemies' as const } } };
    const rng = makeRng(1);
    let s = startBattle([{ ...ally('kai', { crit: 0, spd: 99 }), hp: 1 }], ['slime', 'slime'], allSlimes, rng);
    s = structuredClone(s);
    for (const e of s.units.filter((u) => u.side === 'enemy')) e.stats.reflect = 1;
    s = act(s, 'a0', 'kai_strike', null, allSlimes, rng);
    expect(s.units[0].hp).toBe(0);
    expect(s.log.filter((e) => e.t === 'damage' && e.src === 'a0').map((e) => e.dst)).toEqual(['e0']);
    expect(s.units[2].hp).toBe(pack.enemies.slime.base.hp);
    expect(s.result).toBe('lose');
  });

  it('intentOf matches the next autoAct', () => {
    const rng = makeRng(5);
    let s = startBattle([ally('kai', { def: 50 }), ally('doyun', { def: 50 })], ['brute'], pack, rng);
    let checked = 0;
    for (let i = 0; i < 60 && s.result === 'ongoing'; i++) {
      const head = s.turnQueue[0];
      if (head.startsWith('e')) {
        const intent = intentOf(s, head, pack);
        const from = s.log.length;
        s = autoAct(s, pack, rng);
        const evs = s.log.slice(from).filter((e) => e.src === head && ['damage', 'heal', 'guard'].includes(e.t));
        expect(evs.map((e) => e.t)).toEqual(evs.map(() => pack.skills[intent.skill].kind));
        expect(evs.map((e) => e.dst)).toEqual(intent.targets);
        checked++;
      } else s = autoAct(s, pack, rng);
    }
    expect(checked).toBeGreaterThan(2);
  });

  it('act on an enemy turn advances its pattern like autoAct', () => {
    const rng = makeRng(5);
    let s = startBattle([ally('kai', { def: 50, hp: 9999 }), ally('doyun', { def: 50, hp: 9999 })], ['brute'], pack, rng);
    const pattern = pack.enemies.brute.pattern;
    const seen: string[] = [];
    for (let i = 0; i < 40 && seen.length < 2 && s.result === 'ongoing'; i++) {
      const head = s.turnQueue[0];
      if (head.startsWith('e')) {
        const intent = intentOf(s, head, pack);
        seen.push(intent.skill);
        s = act(s, head, intent.skill, intent.targets[0] ?? null, pack, rng);
      } else s = autoAct(s, pack, rng);
    }
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(pattern[0]);
    expect(seen[1]).toBe(pattern[1 % pattern.length]);
    expect(pattern.length).toBeGreaterThan(1);
  });

  it('round limit ends in lose', () => {
    const rng = makeRng(2);
    const tuning = { ...defaultTuning, battleRoundLimit: 1 };
    const { s } = run(startBattle([ally('kai')], ['brute'], pack, rng), rng, tuning);
    expect(s.result).toBe('lose');
    expect(s.units[0].hp).toBeGreaterThan(0);
  });

  it('skill on cooldown throws', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai')], ['slime'], pack, rng);
    s = act(s, 'a0', 'kai_guard', null, pack, rng);
    s = autoAct(s, pack, rng);
    expect(s.turnQueue[0]).toBe('a0');
    expect(() => act(s, 'a0', 'kai_guard', null, pack, rng)).toThrow();
  });

  it('acting out of turn throws', () => {
    const rng = makeRng(1);
    const s = startBattle([ally('kai')], ['slime'], pack, rng);
    expect(() => act(s, 'e0', 'e_bite', 'a0', pack, rng)).toThrow();
  });

  it('a heal event reports the hp actually restored, capped at max hp (R27)', () => {
    const rng = makeRng(1);
    const kai = pack.characters.kai.base;
    const heal = Math.round(pack.skills.ren_heal.power * pack.characters.ren.base.atk);
    const missing = heal - 3; // less missing than the heal would restore: the heal is capped
    let s = startBattle([{ ...ally('kai'), hp: kai.hp - missing }, ally('ren')], ['slime'], pack, rng);
    expect(s.turnQueue[0]).toBe('a1');
    s = act(s, 'a1', 'ren_heal', 'a0', pack, rng);
    const ev = s.log.find((e) => e.t === 'heal');
    expect(s.units[0].hp).toBe(kai.hp);
    expect(ev?.amount).toBe(missing);
  });

  it('a heal on a full-hp ally reports 0 restored', () => {
    const rng = makeRng(1);
    let s = startBattle([ally('kai'), ally('ren')], ['slime'], pack, rng);
    s = act(s, 'a1', 'ren_heal', 'a0', pack, rng);
    expect(s.log.find((e) => e.t === 'heal')?.amount).toBe(0);
  });

  it('an uncapped heal reports the whole heal', () => {
    const rng = makeRng(1);
    const heal = Math.round(pack.skills.ren_heal.power * pack.characters.ren.base.atk);
    let s = startBattle([{ ...ally('kai'), hp: 10 }, ally('ren')], ['slime'], pack, rng);
    s = act(s, 'a1', 'ren_heal', 'a0', pack, rng);
    expect(s.log.find((e) => e.t === 'heal')?.amount).toBe(heal);
    expect(s.units[0].hp).toBe(10 + heal);
  });

  it('does not mutate its input and freezes after the result', () => {
    const rng = makeRng(9);
    const s0 = startBattle([ally('kai')], ['slime'], pack, rng);
    const snap = JSON.stringify(s0);
    autoAct(s0, pack, rng);
    expect(JSON.stringify(s0)).toBe(snap);
    const { s } = run(s0, rng);
    expect(autoAct(s, pack, rng)).toBe(s);
  });
});
