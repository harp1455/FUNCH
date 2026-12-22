// Vitest: the party screen's rules (src/core/party.ts) — chip taps on the draft party, when a
// party may be saved, combat power, and the detail panel's stat rows with their upgrade offer.
import { describe, expect, it } from 'vitest';
import config from '../../../data/config.json';
import { loadBasePack } from '../../../src/core/content';
import { loadTestPack } from '../fixtures/pack';
import { formatStat } from '../../../src/core/labels';
import { attackTypesOf, combatPower, isPartyValid, partyPower, runFoes, statRows, toggleMember } from '../../../src/core/party';
import { newProgress, type Progress } from '../../../src/core/progress';
import { STAT_KEYS, effectiveStats, upgradeCost } from '../../../src/core/stats';
import { defaultTuning } from '../../../src/core/tuning';
import type { ContentPack, StatBlock } from '../../../src/core/types';

const pack = loadTestPack();
const fresh = (): Progress => newProgress(pack);
/** Weights that make power read straight off the numbers (boundary values are the point here). */
const WEIGHTS: StatBlock = { hp: 1, atk: 5, def: 4, spd: 3, crit: 200, reflect: 200 };

describe('toggleMember', () => {
  it('puts a character who is not in the party into the first empty slot', () => {
    const before = ['kai'];
    const r = toggleMember(before, 'ren', 5);
    expect(r).toEqual({ party: ['kai', 'ren'], change: 'added' });
    expect(before).toEqual(['kai']);
  });

  it('takes a member out and closes the gap, keeping the others in order', () => {
    expect(toggleMember(['kai', 'ren', 'jin'], 'ren', 5)).toEqual({ party: ['kai', 'jin'], change: 'removed' });
    expect(toggleMember(['kai'], 'kai', 5)).toEqual({ party: [], change: 'removed' });
  });

  it('leaves a full party as it is and says it is full', () => {
    const full = ['kai', 'ren'];
    const r = toggleMember(full, 'jin', 2);
    expect(r).toEqual({ party: ['kai', 'ren'], change: 'full' });
    expect(r.party).not.toBe(full);
  });
});

describe('isPartyValid', () => {
  it('accepts 1 up to max members and nothing else', () => {
    expect(isPartyValid([], 5)).toBe(false);
    expect(isPartyValid(['kai'], 5)).toBe(true);
    expect(isPartyValid(['kai', 'ren', 'doyun', 'haru', 'jin'], 5)).toBe(true);
    expect(isPartyValid(['kai', 'ren', 'doyun'], 2)).toBe(false);
  });

  it('rejects the same character twice', () => {
    expect(isPartyValid(['kai', 'kai'], 5)).toBe(false);
  });
});

describe('combatPower', () => {
  it('is the weighted sum of the stats, rounded', () => {
    expect(combatPower({ hp: 100, atk: 18, def: 8, spd: 10, crit: 0.05, reflect: 0 }, WEIGHTS)).toBe(262);
    expect(combatPower({ hp: 0.4, atk: 0, def: 0, spd: 0, crit: 0, reflect: 0 }, WEIGHTS)).toBe(0);
  });

  it('sums the members for a party', () => {
    const p = fresh();
    const statsOf = (c: string): StatBlock => effectiveStats(c, p, pack);
    const each = ['kai', 'ren'].map(c => combatPower(statsOf(c), WEIGHTS));
    expect(partyPower(['kai', 'ren'], statsOf, WEIGHTS)).toBe(each[0] + each[1]);
    expect(partyPower([], statsOf, WEIGHTS)).toBe(0);
  });

  it('takes its weights from data/config.json', () => {
    expect(defaultTuning.powerWeights).toEqual({
      hp: config.powerHp.value, atk: config.powerAtk.value, def: config.powerDef.value,
      spd: config.powerSpd.value, crit: config.powerCrit.value, reflect: config.powerReflect.value,
    });
  });
});

describe('statRows', () => {
  it('lists the six stats in order with the next level offered for an upgradable stat', () => {
    const p = fresh();
    const rows = statRows('kai', p, pack);
    expect(rows.map(r => r.stat)).toEqual(STAT_KEYS);
    const hp = pack.upgrades.find(u => u.stat === 'hp')!;
    expect(rows[0]).toEqual({
      stat: 'hp', value: pack.characters.kai.base.hp, level: 0, maxLevel: hp.maxLevel,
      cost: upgradeCost(hp, 0), gain: hp.perLevel, affordable: false,
    });
  });

  it('marks an upgrade affordable once the currency covers its cost', () => {
    const p = fresh();
    const atk = pack.upgrades.find(u => u.stat === 'atk')!;
    p.upgradeLevels.kai = { atk: 2 };
    p.currency = upgradeCost(atk, 2);
    const row = statRows('kai', p, pack).find(r => r.stat === 'atk')!;
    expect(row).toMatchObject({ level: 2, cost: upgradeCost(atk, 2), affordable: true });
    expect(row.value).toBe(pack.characters.kai.base.atk + 2 * atk.perLevel);
    p.currency -= 1;
    expect(statRows('kai', p, pack).find(r => r.stat === 'atk')!.affordable).toBe(false);
  });

  it('offers nothing at the max level', () => {
    const p = fresh();
    const spd = pack.upgrades.find(u => u.stat === 'spd')!;
    p.upgradeLevels.kai = { spd: spd.maxLevel };
    p.currency = 1_000_000;
    expect(statRows('kai', p, pack).find(r => r.stat === 'spd')).toMatchObject({
      level: spd.maxLevel, maxLevel: spd.maxLevel, cost: null, gain: null, affordable: false,
    });
  });

  it('has no upgrade for a stat the pack does not sell', () => {
    const p = fresh();
    p.currency = 1_000_000;
    expect(statRows('kai', p, pack).find(r => r.stat === 'reflect')).toEqual({
      stat: 'reflect', value: 0, level: 0, maxLevel: null, cost: null, gain: null, affordable: false,
    });
  });

  it('previews the gain the stat really gets, after the 0..1 clamp', () => {
    const capped: ContentPack = structuredClone(pack);
    capped.characters.kai.base.crit = 0.8;
    capped.upgrades.push({ stat: 'crit', perLevel: 0.5, costBase: 10, costGrowth: 1, maxLevel: 3 });
    const row = statRows('kai', newProgress(capped), capped).find(r => r.stat === 'crit')!;
    expect(row.value).toBe(0.8);
    expect(row.gain).toBeCloseTo(0.2, 10);
  });

  it('throws for an unknown character', () => {
    expect(() => statRows('nobody', fresh(), pack)).toThrow();
  });
});

describe('formatStat', () => {
  it('shows crit and reflect as a percentage and other stats as they are', () => {
    expect(formatStat('crit', 0.05)).toBe('5%');
    expect(formatStat('reflect', 0)).toBe('0%');
    expect(formatStat('hp', 110)).toBe('110');
  });
});

describe('what a hunt asks of the party', () => {
  const base = loadBasePack();

  it('counts the attack types a member has learned, not the ones still ahead', () => {
    const p = newProgress(base), all = Object.keys(base.characters);
    for (const id of all) {
      const now = attackTypesOf(id, p, base), later = attackTypesOf(id, { ...p, exp: { [id]: 999999 } }, base);
      expect(now.length, id).toBeGreaterThan(0);
      for (const type of now) expect(later, id).toContain(type);
    }
  });

  it('lists each enemy of a run once, in the order met, marking the last battle\'s', () => {
    expect(runFoes({ runs: { r: { id: 'r', battles: [['a'], ['a', 'b', 'b'], ['c', 'a']], rewards: { exp: 0, currency: 0 } } } }, 'r')).toEqual([
      { id: 'a', count: 3, last: true }, { id: 'b', count: 2, last: false }, { id: 'c', count: 1, last: true },
    ]);
    expect(runFoes(base, 'no_such_run')).toEqual([]);
  });
});
