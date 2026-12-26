// Vitest: 전투 안내 (spec docs/superpowers/specs/2026-12-26-battle-teaching-design.md §1, §5): which
// guide is due as an ally's turn opens, what the turn shows the guides, why a lost battle was lost,
// and the seen list's stored text. On a small pack of its own.
import { describe, expect, it } from 'vitest';
import { act, intentOf, startBattle, type BattleState, type Block } from '../../../src/core/battle';
import {
  GUIDES, GUIDE_POOLS, HEAT_GUIDE_BATTLE, allyMoment, dueGuide, guidePool, lossCause, parseSeenGuides, serializeSeenGuides, type GuideMoment,
} from '../../../src/core/battleGuide';
import { castOf, loadBasePack } from '../../../src/core/content';
import { linePool } from '../../../src/core/lines';
import { defaultTuning, type Tuning } from '../../../src/core/tuning';
import type { ContentPack, EnemyDef, SkillDef, StatBlock } from '../../../src/core/types';

const stats = (over: Partial<StatBlock> = {}): StatBlock => ({ hp: 100, atk: 20, def: 0, spd: 10, crit: 0, reflect: 0, ...over });
const skill = (id: string, over: Partial<SkillDef>): SkillDef => ({ id, name: id, target: 'enemy', power: 1, kind: 'damage', cooldown: 0, ...over });
const enemy = (id: string, over: Partial<EnemyDef>): EnemyDef => ({ id, name: id, base: stats({ hp: 200, atk: 10, spd: 1 }), pattern: ['bite'], ...over });
const SKILLS = [
  skill('jab', { type: 'strike', heat: 1 }), skill('kick', { type: 'rush', heat: 1 }), skill('slam', { type: 'strike', heat: -2 }),
  skill('bite', {}), skill('gather', { target: 'self', kind: 'charge' }), skill('crash', { power: 3 }),
];
const pack = {
  id: 't', version: '1', augments: {}, runs: {}, scenes: {}, chapters: {}, scripts: {}, upgrades: [],
  skills: Object.fromEntries(SKILLS.map((s) => [s.id, s])),
  characters: { one: { id: 'one', name: 'one', base: stats(), skills: ['jab', 'kick', 'slam'], outfits: [], portrait: '' } },
  enemies: Object.fromEntries([
    enemy('dummy', { weak: ['strike'], posture: 2 }),
    enemy('plain', {}),
    enemy('charger', { weak: ['strike'], posture: 2, pattern: ['gather', 'crash', 'bite'] }),
  ].map((e) => [e.id, e])),
} as unknown as ContentPack;
const tuning: Tuning = { ...defaultTuning, heatMax: 5, heatStart: 2, ultMax: 100, ultGainAct: 0, ultGainHit: 0 };
const rng = (): number => 0.99;
const fresh = (enemies: string[], ally: { hp?: number; stats?: StatBlock } = {}): BattleState =>
  startBattle([{ defId: 'one', stats: stats({ spd: 20 }), ...ally }], enemies, pack, rng, tuning);
/** The current actor uses `id` (an enemy: what it announced), met with `block`. */
const go = (s: BattleState, id: string | null, target: string | null = null, block: Block = 'miss', t: Tuning = tuning): BattleState => {
  const uid = s.turnQueue[0];
  const sk = id ?? intentOf(s, uid, pack).skill;
  return act(s, uid, sk, target ?? (uid.startsWith('e') ? 'a0' : null), pack, rng, t, block);
};
const moment = (over: Partial<GuideMoment> = {}): GuideMoment => ({ battle: 0, weakTarget: false, rallyReady: false, ultReady: false, heatShort: false, ...over });

describe('dueGuide', () => {
  it('gives nothing when no moment has come', () => {
    // Arrange
    const m = moment();

    // Act
    const due = dueGuide(m, []);

    // Assert
    expect(due).toBeNull();
  });

  it('takes weak, rally, ult and heat in that order, one at a time', () => {
    // Arrange
    const all = moment({ weakTarget: true, rallyReady: true, ultReady: true, heatShort: true });

    // Act
    const order = [[], ['weak'], ['weak', 'rally'], ['weak', 'rally', 'ult'], ['weak', 'rally', 'ult', 'heat']].map((seen) => dueGuide(all, seen));

    // Assert
    expect(order).toEqual(['weak', 'rally', 'ult', 'heat', null]);
  });

  it('brings heat in a hunt\'s third battle even when no skill is short of 열기', () => {
    // Arrange
    const second = moment({ battle: HEAT_GUIDE_BATTLE - 1 }), third = moment({ battle: HEAT_GUIDE_BATTLE });

    // Act
    const due = [dueGuide(second, []), dueGuide(third, []), dueGuide(third, ['heat'])];

    // Assert
    expect(due).toEqual([null, 'heat', null]);
  });

  it('never gives block or auto: those have moments of their own', () => {
    // Arrange
    const all = moment({ battle: 9, weakTarget: true, rallyReady: true, ultReady: true, heatShort: true });

    // Act
    const due = dueGuide(all, ['weak', 'rally', 'ult', 'heat']);

    // Assert
    expect(due).toBeNull();
  });
});

describe('allyMoment', () => {
  it('sees an enemy weak to a usable skill, and none when every enemy lacks a weakness', () => {
    // Arrange
    const weak = fresh(['dummy']), plain = fresh(['plain']);

    // Act
    const m = [allyMoment(weak, 1, pack, { rally: true, ult: false }), allyMoment(plain, 0, pack, { rally: false, ult: true })];

    // Assert
    expect(m).toEqual([
      { battle: 1, weakTarget: true, rallyReady: true, ultReady: false, heatShort: false },
      { battle: 0, weakTarget: false, rallyReady: false, ultReady: true, heatShort: false },
    ]);
  });

  it('sees a skill out of reach for want of 열기', () => {
    // Arrange: slam costs 2 열기 and the battle starts with 2; with 0 it is out of reach.
    const s = fresh(['plain']);
    const cold = { ...s, heat: 0 };

    // Act
    const m = [allyMoment(s, 0, pack, { rally: false, ult: false }).heatShort, allyMoment(cold, 0, pack, { rally: false, ult: false }).heatShort];

    // Assert
    expect(m).toEqual([false, true]);
  });
});

describe('lossCause', () => {
  /** One ally with `hp` against the charger: he kicks (no weakness, so it keeps its gathered attack), it gathers, he kicks, it crashes. */
  const toCrash = (hp: number): BattleState => go(go(go(fresh(['charger'], { hp }), 'kick', 'e0'), null), 'kick', 'e0');

  it('is null for a battle not lost', () => {
    // Arrange
    const s = fresh(['plain']);

    // Act
    const causes = [lossCause(s), lossCause({ ...s, result: 'win' })];

    // Assert
    expect(causes).toEqual([null, null]);
  });

  it('is big when the gathered attack fells the ally unmet', () => {
    // Arrange
    const before = toCrash(5);

    // Act
    const after = go(before, null);

    // Assert
    expect(after.result).toBe('lose');
    expect(lossCause(after)).toBe('big');
  });

  it('is worn when the gathered attack was met and fells him anyway', () => {
    // Arrange
    const before = toCrash(5);

    // Act
    const after = go(before, null, null, 'good');

    // Assert
    expect(after.result).toBe('lose');
    expect(after.log.some((e) => e.t === 'block')).toBe(true);
    expect(lossCause(after)).toBe('worn');
  });

  it('is worn when a plain attack fells him', () => {
    // Arrange: the plain enemy only bites.
    const s = go(fresh(['plain'], { hp: 5 }), 'kick', 'e0');

    // Act
    const after = go(s, null);

    // Assert
    expect(after.result).toBe('lose');
    expect(lossCause(after)).toBe('worn');
  });

  it('is rounds when the round limit runs out with him standing', () => {
    // Arrange
    const short = { ...tuning, battleRoundLimit: 1 };
    let s = startBattle([{ defId: 'one', stats: stats({ spd: 20, hp: 999 }) }], ['plain'], pack, rng, short);

    // Act
    for (let i = 0; i < 6 && s.result === 'ongoing'; i++) {
      const ally = s.turnQueue[0].startsWith('a');
      s = go(s, ally ? 'kick' : null, ally ? 'e0' : null, 'miss', short);
    }

    // Assert
    expect(s.result).toBe('lose');
    expect(lossCause(s)).toBe('rounds');
  });
});

describe('guide data and the seen list', () => {
  it('names a pool for every guide', () => {
    // Arrange
    const ids = GUIDES.map((g) => g.id);

    // Act
    const pools = ids.map(guidePool);

    // Assert
    expect(ids).toEqual(['weak', 'rally', 'ult', 'heat', 'block', 'auto']);
    expect(GUIDE_POOLS).toEqual(pools);
    expect(pools[0]).toBe('guide_weak');
  });

  it('has lines in the base pack for every guide, said by its speaker (design/narrative/scripts/lines-battle-guide.md)', () => {
    // Arrange
    const base = loadBasePack(), cast = castOf(base);

    // Act
    const speakers = GUIDES.map((g) => [...new Set(linePool(base, guidePool(g.id)).map((l) => cast[l.speaker ?? '']))]);

    // Assert
    expect(speakers).toEqual(GUIDES.map((g) => [g.speaker]));
  });

  it('reads back what it stores, and anything unreadable as none seen', () => {
    // Arrange
    const text = serializeSeenGuides(['weak', 'rally', 'weak']);

    // Act
    const read = [parseSeenGuides(text), parseSeenGuides(null), parseSeenGuides('{'), parseSeenGuides('{"weak":1}'), parseSeenGuides('["block", 3, ""]')];

    // Assert
    expect(read).toEqual([['weak', 'rally'], [], [], [], ['block']]);
  });
});
