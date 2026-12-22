import { describe, expect, it } from 'vitest';
import { loadTestPack } from '../fixtures/pack';
import { newProgress, type Progress } from '../../../src/core/progress';
import { buyUpgrade, canUpgrade, effectiveStats, unlockedOutfits, upgradeCost } from '../../../src/core/stats';
import type { UpgradeDef } from '../../../src/core/types';

const pack = loadTestPack();
const def = (stat: string): UpgradeDef => pack.upgrades.find((u) => u.stat === stat)!;
const fresh = (): Progress => newProgress(pack);

describe('effectiveStats', () => {
  it('sums base, upgrade levels, scene bonuses and run mods', () => {
    const p = fresh();
    p.upgradeLevels.kai = { atk: 2 };
    p.sceneBonuses.kai = { atk: 3, hp: 5 };
    const s = effectiveStats('kai', p, pack, { atk: 4 });
    const base = pack.characters.kai.base;
    expect(s.atk).toBe(base.atk + 2 * def('atk').perLevel + 3 + 4);
    expect(s.hp).toBe(base.hp + 5);
    expect(s.def).toBe(base.def);
  });

  it('clamps crit and reflect to [0,1] and floors other stats at 0', () => {
    const p = fresh();
    const s = effectiveStats('kai', p, pack, { reflect: 1.4, crit: 2, atk: -999 });
    expect(s.reflect).toBe(1);
    expect(s.crit).toBe(1);
    expect(s.atk).toBe(0);
    expect(effectiveStats('kai', p, pack, { crit: -5 }).crit).toBe(0);
  });

  it('throws on unknown character', () => {
    expect(() => effectiveStats('nobody', fresh(), pack)).toThrow();
  });
});

describe('upgradeCost', () => {
  it('level 0 costs costBase, later levels follow the growth formula', () => {
    const d = def('atk');
    expect(upgradeCost(d, 0)).toBe(d.costBase);
    expect(upgradeCost(d, 3)).toBe(Math.round(d.costBase * d.costGrowth ** 3));
  });
});

describe('buyUpgrade', () => {
  it('returns a new Progress with currency spent and level raised, input untouched', () => {
    const p = fresh();
    p.currency = 1000;
    const before = structuredClone(p);
    const r = buyUpgrade(p, 'kai', 'hp', pack);
    expect('error' in r).toBe(false);
    const next = r as Progress;
    expect(next.currency).toBe(1000 - upgradeCost(def('hp'), 0));
    expect(next.upgradeLevels.kai.hp).toBe(1);
    expect(p).toEqual(before);
  });

  it('errors with currency when too poor', () => {
    const p = fresh();
    p.currency = def('hp').costBase - 1;
    expect(buyUpgrade(p, 'kai', 'hp', pack)).toEqual({ error: 'currency' });
  });

  it('errors with max before currency when at max level', () => {
    const p = fresh();
    p.upgradeLevels.kai = { spd: def('spd').maxLevel };
    p.currency = 0;
    expect(buyUpgrade(p, 'kai', 'spd', pack)).toEqual({ error: 'max' });
  });

  it('throws on unknown stat or character', () => {
    expect(() => buyUpgrade(fresh(), 'kai', 'crit', pack)).toThrow();
    expect(() => buyUpgrade(fresh(), 'nobody', 'hp', pack)).toThrow();
  });
});

describe('unlockedOutfits', () => {
  it('unlocks kai_alt once upgrades raise hp to its threshold', () => {
    let p = fresh();
    expect(unlockedOutfits('kai', p, pack)).toEqual(['kai_default']);
    p.currency = 100000;
    for (let i = 0; i < def('hp').maxLevel && !unlockedOutfits('kai', p, pack).includes('kai_alt'); i++) {
      p = buyUpgrade(p, 'kai', 'hp', pack) as Progress;
    }
    expect(unlockedOutfits('kai', p, pack)).toEqual(['kai_default', 'kai_alt']);
  });
});

describe('canUpgrade', () => {
  it('is true exactly when some upgrade could be bought now', () => {
    const cheapest = Math.min(...pack.upgrades.map((u) => upgradeCost(u, 0)));
    expect(canUpgrade({ ...fresh(), currency: cheapest }, 'kai', pack)).toBe(true);
    expect(canUpgrade({ ...fresh(), currency: cheapest - 1 }, 'kai', pack)).toBe(false);
    const maxed = { ...fresh(), currency: 1e9, upgradeLevels: { kai: Object.fromEntries(pack.upgrades.map((u) => [u.stat, u.maxLevel])) } };
    expect(canUpgrade(maxed, 'kai', pack)).toBe(false);
  });
});
