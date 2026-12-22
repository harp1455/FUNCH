// Vitest: the break rules (docs/superpowers/specs/2026-12-22-battle-break-design.md §1-§5): 약점 and
// 자세, a broken enemy's lost turn, 전원 협공, the team's 열기, 방벽 and counter stances, an enemy's
// gathered attack and its 막기, rage, and what perks and traits change. On a small pack of its own.
import { describe, expect, it } from 'vitest';
import { act, canRally, canUse, comingUp, gathering, intentOf, isDown, previewHit, rally, startBattle, type BattleState } from '../../../src/core/battle';
import { autoAct, autoMove, bestTarget } from '../../../src/core/battleAuto';
import { defaultTuning, type Tuning } from '../../../src/core/tuning';
import type { ContentPack, EnemyDef, SkillDef, StatBlock } from '../../../src/core/types';

const stats = (over: Partial<StatBlock> = {}): StatBlock => ({ hp: 100, atk: 20, def: 0, spd: 10, crit: 0, reflect: 0, ...over });
const skill = (id: string, over: Partial<SkillDef>): SkillDef => ({ id, name: id, target: 'enemy', power: 1, kind: 'damage', cooldown: 0, ...over });
const enemy = (id: string, over: Partial<EnemyDef>): EnemyDef => ({ id, name: id, base: stats({ hp: 200, atk: 10, spd: 1 }), pattern: ['bite'], ...over });
const SKILLS = [
  skill('jab', { type: 'strike', heat: 1 }), skill('kick', { type: 'rush', heat: 1 }),
  skill('slam', { type: 'strike', breaks: 2, heat: -1 }), skill('burst', { type: 'strike', target: 'allEnemies', heat: -2 }),
  skill('ram', { type: 'rush', pierce: true, breaks: 2 }),
  skill('wall', { target: 'self', kind: 'guard', cover: true, heat: -1 }), skill('duck', { target: 'self', kind: 'guard', counter: 1 }),
  skill('brace', { target: 'allAllies', kind: 'guard' }), skill('rally_heal', { target: 'allAllies', kind: 'heal', power: 1 }), skill('drain', { type: 'strike', drain: 0.5 }),
  skill('bite', {}), skill('gather', { target: 'self', kind: 'charge' }), skill('crash', { power: 3 }),
  skill('flame', { target: 'allEnemies', power: 2, element: 'fire' }),
];
const pack = {
  id: 't', version: '1', augments: {}, runs: {}, scenes: {}, chapters: {}, scripts: {}, upgrades: [],
  skills: Object.fromEntries(SKILLS.map((s) => [s.id, s])),
  characters: Object.fromEntries(['one', 'two'].map((id) => [id, {
    id, name: id, base: stats(), skills: ['jab', 'kick', 'slam', 'burst', 'wall', 'duck', 'brace', 'rally_heal', 'drain'], ultimate: 'ram', outfits: [], portrait: '',
  }])),
  enemies: Object.fromEntries([
    enemy('dummy', { weak: ['strike'], posture: 2 }),
    enemy('tough', { weak: ['strike'], posture: 3 }),
    enemy('plain', {}),
    enemy('charger', { weak: ['strike'], posture: 2, pattern: ['gather', 'crash', 'bite'] }),
    enemy('fire', { pattern: ['flame'] }),
    enemy('beast', { weak: ['strike'], posture: 2, rage: { at: 0.5, pattern: ['gather', 'flame'] } }),
  ].map((e) => [e.id, e])),
} as unknown as ContentPack;
const tuning: Tuning = {
  ...defaultTuning, heatMax: 5, heatStart: 2, heatOnBreak: 1, weakBonus: 0.5, brokenBonus: 0.5, breakToughen: 1, rallyPower: 1, brokenTurns: 1,
  blockGood: 0.5, blockPerfect: 0.8, blockBreaks: 1, blockHeat: 1, ultMax: 100, ultGainAct: 0, ultGainHit: 0,
};
const rng = () => 0.99;
type Ally = Parameters<typeof startBattle>[0][number];
const fresh = (enemies: string[], allies: Partial<Ally>[] = [{}, {}], perks = {}): BattleState =>
  startBattle(allies.map((a, i) => ({ defId: i === 0 ? 'one' : 'two', stats: stats({ spd: 20 - i }), ...a })), enemies, pack, rng, tuning, perks);
const u = (s: BattleState, uid: string) => s.units.find((x) => x.uid === uid)!;
/** The current actor uses `id`. */
const go = (s: BattleState, id: string, target: string | null = null) => act(s, s.turnQueue[0], id, target, pack, rng, tuning);
const kinds = (s: BattleState, from: BattleState) => s.log.slice(from.log.length).map((e) => e.t);

describe('약점 and 자세', () => {
  it('a weak hit does weakBonus more and takes its breaks; another type takes nothing', () => {
    const s = fresh(['tough']);
    expect(previewHit(s, 'a0', 'e0', 'jab', pack, tuning)).toEqual({ damage: 30, weak: true, pips: 1, breaks: false, kills: false });
    expect(previewHit(s, 'a0', 'e0', 'kick', pack, tuning)).toMatchObject({ damage: 20, weak: false, pips: 0 });
    const next = go(s, 'slam', 'e0');
    expect(u(next, 'e0')).toMatchObject({ hp: 170, posture: 1, broken: false });
    expect(kinds(next, s)).toEqual(['damage', 'weak', 'turn']);
  });

  it('pierce takes 자세 without a weakness, and an enemy without 자세 is never broken', () => {
    const s = fresh(['dummy', 'plain'], [{ ult: 100 }]);
    const next = act(s, 'a0', 'ram', 'e0', pack, rng, tuning);
    expect(u(next, 'e0')).toMatchObject({ posture: 0, broken: true });
    const other = act(s, 'a0', 'ram', 'e1', pack, rng, tuning);
    expect(u(other, 'e1').broken).toBe(false);
  });

  it('a broken enemy takes brokenBonus more, loses a turn, then stands up tougher and acts', () => {
    let s = go(fresh(['dummy']), 'slam', 'e0');
    expect(u(s, 'e0')).toMatchObject({ broken: true, down: 1 });
    expect(previewHit(s, 'a1', 'e0', 'kick', pack, tuning).damage).toBe(30);
    s = go(s, 'wall'); // a1; then e0 is skipped and round 2 begins with a0
    expect(s.round).toBe(2);
    expect(s.turnQueue[0]).toBe('a0');
    expect(s.log.some((e) => e.t === 'down' && e.src === 'e0')).toBe(true);
    s = go(go(s, 'kick', 'e0'), 'kick', 'e0');
    expect(s.turnQueue[0]).toBe('e0');
    expect(u(s, 'e0')).toMatchObject({ broken: false, posture: 3, postureMax: 3 });
  });
});

describe('전원 협공', () => {
  it('opens with a break, strikes every broken enemy with every ally, and costs no turn', () => {
    const s = go(fresh(['dummy', 'plain']), 'slam', 'e0');
    expect(canRally(s)).toBe(true);
    const next = rally(s, pack, tuning);
    expect(next.turnQueue[0]).toBe('a1');
    expect(next.log.slice(s.log.length).map((e) => [e.t, e.src, e.dst])).toEqual([['rally', 'a1', undefined], ['damage', 'a0', 'e0'], ['damage', 'a1', 'e0']]);
    expect(u(next, 'e0').hp).toBe(u(s, 'e0').hp - 60);
    expect(u(next, 'e1').hp).toBe(200);
    expect(canRally(next)).toBe(false);
    expect(() => rally(next, pack, tuning)).toThrow('no rally');
  });

  it('can win the battle, and closes when the enemy stands up again', () => {
    const s = go(fresh(['dummy']), 'slam', 'e0');
    u(s, 'e0').hp = 10;
    expect(rally(s, pack, tuning)).toMatchObject({ result: 'win' });
    let t = go(go(fresh(['dummy']), 'slam', 'e0'), 'wall');
    t = go(go(t, 'kick', 'e0'), 'kick', 'e0');
    t = autoAct(t, pack, rng, tuning);
    expect(t.turnQueue[0]).toBe('a0');
    expect(canRally(t)).toBe(false);
  });
});

describe('열기', () => {
  it('starts at heatStart, is gained by basic attacks and breaks, spent by skills, and gates them', () => {
    let s = fresh(['dummy']);
    expect(s.heat).toBe(2);
    s = go(s, 'burst'); // -2, weak, 자세 1 left
    expect(s.heat).toBe(0);
    expect(canUse(s, 'a1', 'slam', pack)).toBe(false);
    expect(() => go(s, 'slam', 'e0')).toThrow('needs 1 heat');
    s = go(s, 'jab', 'e0'); // +1, and the break +1
    expect(s.heat).toBe(2);
  });

  it('stops at heatMax, which perks raise', () => {
    const s = fresh(['plain'], [{}, { perks: { heatMax: 1 } }], { heatStart: 9 });
    expect([s.heat, s.heatMax]).toEqual([6, 6]);
    expect(go(s, 'jab', 'e0').heat).toBe(6);
  });
});

describe('stances', () => {
  it('방벽 takes the attack aimed at a teammate, halved, until his next turn; the badge follows', () => {
    let s = fresh(['plain'], [{}, { hp: 50 }]);
    expect(intentOf(s, 'e0', pack).targets).toEqual(['a1']);
    s = go(s, 'wall');
    expect(intentOf(s, 'e0', pack).targets).toEqual(['a0']);
    s = autoAct(go(s, 'kick', 'e0'), pack, rng, tuning);
    expect([u(s, 'a0').hp, u(s, 'a1').hp]).toEqual([95, 50]);
    expect(s.log.some((e) => e.t === 'cover' && e.src === 'a0' && e.dst === 'a1')).toBe(true);
    expect(u(s, 'a0')).toMatchObject({ cover: false, guard: false }); // his turn again
  });

  it('a counter stance strikes every attacker back', () => {
    let s = fresh(['plain', 'plain'], [{}]);
    s = go(s, 'duck');
    s = autoAct(autoAct(s, pack, rng, tuning), pack, rng, tuning);
    expect(u(s, 'a0').hp).toBe(90);
    expect([u(s, 'e0').hp, u(s, 'e1').hp]).toEqual([180, 180]);
  });
});

describe('stances given and kept', () => {
  it('a guard over the whole team keeps the cover and the counter others already took', () => {
    let s = fresh(['plain'], [{}, {}, {}]);
    s = go(go(go(s, 'wall'), 'duck'), 'brace');
    expect(s.turnQueue[0]).toBe('e0');
    expect(u(s, 'a0')).toMatchObject({ guard: true, cover: true });
    expect(u(s, 'a1')).toMatchObject({ guard: true, counter: 1 });
    expect(u(s, 'a2')).toMatchObject({ guard: true, cover: false, counter: 0 });
  });

  it('구조 본능 mends after the blow, so a cover at full hp gets his share', () => {
    let s = fresh(['plain'], [{ perks: { coverHeal: 0.06 } }, { hp: 20 }]);
    s = go(go(s, 'wall'), 'kick', 'e0');
    const next = act(s, 'e0', 'bite', 'a1', pack, rng, tuning);
    expect(kinds(next, s).slice(0, 3)).toEqual(['cover', 'damage', 'heal']);
    expect(u(next, 'a0').hp).toBe(100);
  });

  it('two sources of an opening guard hold two hits', () => {
    let s = go(fresh(['plain', 'plain', 'plain'], [{ perks: { openGuard: 1 } }], { openGuard: 1 }), 'kick', 'e0');
    const hp: number[] = [];
    for (let i = 0; i < 3; i++) hp.push(u(s = autoAct(s, pack, rng, tuning), 'a0').hp);
    expect(hp).toEqual([95, 90, 80]);
  });
});

describe('the gathered attack and 막기', () => {
  const atCrash = (): BattleState => {
    let s = autoAct(go(fresh(['charger'], [{}]), 'kick', 'e0'), pack, rng, tuning); // e0 gathers
    expect(u(s, 'e0').gathered).toBe(true);
    s = go(s, 'kick', 'e0');
    expect(s.turnQueue[0]).toBe('e0');
    return s;
  };

  it('is cut by blockGood or blockPerfect; a perfect block also takes 자세 and gives 열기', () => {
    const s = atCrash();
    const met = (b: 'miss' | 'good' | 'perfect') => act(s, 'e0', 'crash', 'a0', pack, rng, tuning, b);
    expect(u(met('miss'), 'a0').hp).toBe(70);
    expect(u(met('good'), 'a0').hp).toBe(85);
    const perfect = met('perfect');
    expect(u(perfect, 'a0').hp).toBe(94);
    expect(u(perfect, 'e0').posture).toBe(1);
    expect(perfect.heat).toBe(s.heat + 1);
  });

  it('counts only for the gathered attack', () => {
    const s = go(fresh(['plain'], [{}]), 'kick', 'e0');
    expect(u(act(s, 'e0', 'bite', 'a0', pack, rng, tuning, 'perfect'), 'a0').hp).toBe(90);
  });

  it('is cancelled by a break: the enemy goes on with the skill after it', () => {
    let s = autoAct(go(fresh(['charger'], [{}]), 'kick', 'e0'), pack, rng, tuning);
    s = go(s, 'slam', 'e0');
    expect(u(s, 'e0')).toMatchObject({ gathered: false, broken: true });
    expect(intentOf(s, 'e0', pack).skill).toBe('bite');
  });
});

describe('rage', () => {
  it('begins on the first turn at or under its share of hp, with a new pattern and full 자세', () => {
    let s = fresh(['beast'], [{}]);
    u(s, 'e0').hp = 110;
    s = go(s, 'jab', 'e0');
    expect(u(s, 'e0')).toMatchObject({ enraged: true, posture: 2 });
    expect(intentOf(s, 'e0', pack).skill).toBe('gather');
    expect(s.log.filter((e) => e.t === 'rage')).toHaveLength(1);
  });

  it('is announced as soon as the enemy is hurt enough: the pattern\'s first skill, no gathered attack', () => {
    // it gathers first, then a teammate still to act hurts it past the mark
    const mad = { ...pack, enemies: { ...pack.enemies, beast: { ...pack.enemies.beast, pattern: ['gather', 'crash'] } } };
    const s = structuredClone(fresh(['beast']));
    Object.assign(u(s, 'e0'), { hp: 110, gathered: true, patternStep: 1 });
    expect(intentOf(s, 'e0', mad).skill).toBe('crash');
    expect(gathering(u(s, 'e0'), mad)).toBe(true);
    const hurt = go(s, 'jab', 'e0');
    expect(hurt.turnQueue[0]).toBe('a1');
    expect(intentOf(hurt, 'e0', mad).skill).toBe('gather');
    expect(gathering(u(hurt, 'e0'), mad)).toBe(false);
    // and that is what it then does
    const turn = act(hurt, 'a1', 'kick', 'e0', mad, rng, tuning);
    expect(autoMove(turn, mad, tuning)).toMatchObject({ kind: 'act', skill: 'gather' });
  });
});

describe('perks and traits', () => {
  it('내화 takes most of a fire attack off, and only of fire', () => {
    const s = go(fresh(['fire'], [{ resist: { fire: 0.6 } }]), 'kick', 'e0');
    expect(previewHit(s, 'e0', 'a0', 'flame', pack, tuning).damage).toBe(8);
    expect(previewHit(s, 'e0', 'a0', 'bite', pack, tuning).damage).toBe(10);
    const next = autoAct(s, pack, rng, tuning);
    expect(next.log).toContainEqual({ t: 'resist', src: 'e0', dst: 'a0', element: 'fire' });
  });

  it('firstHit counts once a battle; endure keeps him up once', () => {
    let s = go(fresh(['plain', 'plain'], [{ perks: { firstHit: 0.8 } }]), 'kick', 'e0');
    s = autoAct(autoAct(s, pack, rng, tuning), pack, rng, tuning);
    expect(u(s, 'a0').hp).toBe(88);
    let t = go(fresh(['plain', 'plain'], [{ hp: 5, perks: { endure: 1 } }]), 'kick', 'e0');
    t = autoAct(t, pack, rng, tuning);
    expect([u(t, 'a0').hp, t.result]).toEqual([1, 'ongoing']);
    expect(autoAct(t, pack, rng, tuning).result).toBe('lose');
  });

  it('two sources of endure keep him up twice', () => {
    let s = go(fresh(['plain', 'plain', 'plain'], [{ hp: 5, perks: { endure: 1 } }], { endure: 1 }), 'kick', 'e0');
    s = autoAct(autoAct(s, pack, rng, tuning), pack, rng, tuning);
    expect([u(s, 'a0').hp, s.result]).toEqual([1, 'ongoing']);
    expect(autoAct(s, pack, rng, tuning).result).toBe('lose');
  });

  it('grit counts in 전원 협공 too, and killHeat for any blow of his that brings an enemy down', () => {
    const at = (hp: number): number => {
      const s = go(fresh(['dummy'], [{ hp, perks: { grit: 0.5 } }, {}]), 'slam', 'e0');
      return u(s, 'e0').hp - u(rally(s, pack, tuning), 'e0').hp;
    };
    expect(at(50) - at(51)).toBe(10);
    const s = go(fresh(['dummy', 'plain'], [{ perks: { killHeat: 1 } }, {}]), 'slam', 'e0');
    u(s, 'e0').hp = 5;
    expect(rally(s, pack, tuning).heat).toBe(s.heat + 1);
    const c = go(fresh(['plain', 'plain'], [{ perks: { killHeat: 1 } }]), 'duck');
    u(c, 'e0').hp = 5;
    const next = autoAct(c, pack, rng, tuning);
    expect(kinds(next, c)).toContain('counter');
    expect(next.heat).toBe(c.heat + 1);
  });

  it('the run\'s perks and his own add up, a trait being his alone', () => {
    const s = fresh(['dummy'], [{ perks: { strikeDmg: 0.5 } }, {}], { strikeDmg: 0.25, breaks: 1 });
    expect(previewHit(s, 'a0', 'e0', 'jab', pack, tuning)).toMatchObject({ damage: 45, pips: 2, breaks: true });
    expect(previewHit(s, 'a1', 'e0', 'jab', pack, tuning).damage).toBe(35);
  });

  it('aura weakens enemies while he stands; drain and leech give hp back', () => {
    const s = fresh(['plain'], [{ hp: 50, perks: { aura: 0.5 } }, {}]);
    expect(previewHit(s, 'e0', 'a1', 'bite', pack, tuning).damage).toBe(5);
    expect(u(go(s, 'drain', 'e0'), 'a0').hp).toBe(60);
    const b = go(fresh(['dummy'], [{}, { hp: 50 }], { leech: 0.5 }), 'slam', 'e0');
    expect(u(go(b, 'kick', 'e0'), 'a1').hp).toBe(65);
  });

  it('allAllies heals everyone', () => {
    const s = fresh(['plain'], [{ hp: 10 }, { hp: 95 }]);
    const next = go(s, 'rally_heal');
    expect([u(next, 'a0').hp, u(next, 'a1').hp]).toEqual([30, 100]);
  });
});

describe('who comes next', () => {
  it('lists the round\'s queue, then the next round by speed', () => {
    let s = fresh(['plain'], [{}, {}, {}]);
    expect(comingUp(s)).toEqual(['a0', 'a1', 'a2', 'e0']);
    s = go(go(s, 'duck'), 'duck');
    // the last ally of the round: after the enemy the fastest one opens the next
    expect(comingUp(s)).toEqual(['a2', 'e0', 'a0', 'a1']);
    u(s, 'a0').hp = 0;
    expect(comingUp(s)).toEqual(['a2', 'e0', 'a1']);
  });

  it('a broken enemy that has lost its turn stands up and acts on the next, so its intent counts again', () => {
    let s = go(fresh(['dummy']), 'slam', 'e0');
    expect(isDown(u(s, 'e0'))).toBe(true);
    s = go(s, 'duck'); // a1; e0 loses its turn and round 2 begins
    expect(u(s, 'e0')).toMatchObject({ broken: true, down: 0 });
    expect(isDown(u(s, 'e0'))).toBe(false);
    s = go(go(s, 'duck'), 'duck');
    expect(s.turnQueue[0]).toBe('e0');
    expect(autoMove(s, pack, tuning)).toMatchObject({ kind: 'act', skill: intentOf(s, 'e0', pack).skill });
  });
});

describe('AUTO', () => {
  it('says its move before it makes it', () => {
    const s = go(fresh(['dummy']), 'slam', 'e0');
    expect(autoMove(s, pack, tuning)).toEqual({ kind: 'rally' });
    const t = rally(s, pack, tuning), move = autoMove(t, pack, tuning);
    if (move.kind !== 'act') throw new Error(move.kind);
    expect(autoAct(t, pack, rng, tuning)).toEqual(act(t, 'a1', move.skill, move.target, pack, rng, tuning));
  });

  it('goes for the weakness, calls 전원 협공 at once, and aims a skill where it does the most', () => {
    const s = fresh(['plain', 'dummy']);
    expect(bestTarget(s, 'a0', 'slam', pack, tuning)).toBe('e1');
    expect(bestTarget(s, 'a0', 'burst', pack, tuning)).toBeNull();
    const broke = autoAct(fresh(['dummy']), pack, rng, tuning);
    expect(u(broke, 'e0').broken).toBe(true);
    expect(autoAct(broke, pack, rng, tuning).log.some((e) => e.t === 'rally')).toBe(true);
  });

  it('steps in front of a blow that would bring a teammate down', () => {
    let s = fresh(['charger'], [{}, { hp: 25 }]);
    s = autoAct(go(go(s, 'kick', 'e0'), 'kick', 'e0'), pack, rng, tuning);
    u(s, 'e0').posture = 9;
    expect(u(autoAct(s, pack, rng, tuning), 'a0').cover).toBe(true);
  });
});
