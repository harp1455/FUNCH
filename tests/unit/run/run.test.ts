import { describe, it, expect } from 'vitest';
import { makeRng } from '../../../src/core/rng';
import { loadTestPack } from '../fixtures/pack';
import { newProgress } from '../../../src/core/progress';
import { defaultTuning } from '../../../src/core/tuning';
import { effectiveStats } from '../../../src/core/stats';
import { startRun, offerAugments, pickAugment, onBattleEnd, finishRun, foughtBattle, alliesFor, hpAfterBattle, ultAfterBattle } from '../../../src/core/run';
import type { RunState } from '../../../src/core/run';
import type { StatBlock } from '../../../src/core/types';

const pack = loadTestPack();
const RUN = 'ch1_hunt1';
const runDef = pack.runs[RUN];
const party = ['kai', 'ren'];
const hpAll = (rs: RunState) => Object.fromEntries(rs.party.map((c) => [c, 10]));

/** Plays a won run to the end, always picking the first offered augment. */
function playWin(seed = 1): RunState {
  const rng = makeRng(seed);
  let rs = startRun(RUN, party, pack, rng);
  for (let i = 0; i < runDef.battles.length; i++) {
    rs = onBattleEnd(rs, 'win', hpAll(rs), pack, rng);
    if (rs.status === 'pick') rs = pickAugment(rs, rs.offer[0], pack);
  }
  return rs;
}

describe('run flow', () => {
  it('starts in battle 0 with empty state', () => {
    const rs = startRun(RUN, party, pack, makeRng(1));
    expect(rs).toMatchObject({ runId: RUN, index: 0, augments: [], mods: {}, offer: [], party, partyHp: {}, fought: 0, status: 'battle' });
  });

  it('runs battle -> pick -> battle -> pick -> battle -> won', () => {
    const rng = makeRng(2);
    let rs = startRun(RUN, party, pack, rng);
    expect(rs.status).toBe('battle');
    rs = onBattleEnd(rs, 'win', hpAll(rs), pack, rng);
    expect([rs.status, rs.index, rs.offer.length]).toEqual(['pick', 1, runDef.augmentChoices]);
    rs = pickAugment(rs, rs.offer[0], pack);
    expect([rs.status, rs.offer.length]).toEqual(['battle', 0]);
    rs = onBattleEnd(rs, 'win', hpAll(rs), pack, rng);
    expect([rs.status, rs.index]).toEqual(['pick', 2]);
    rs = pickAugment(rs, rs.offer[0], pack);
    rs = onBattleEnd(rs, 'win', hpAll(rs), pack, rng);
    expect(rs.status).toBe('won');
    expect(rs.augments).toHaveLength(2);
  });

  it('accumulates mods across two picks', () => {
    const rs = playWin(3);
    const expected: Partial<StatBlock> = {};
    for (const id of rs.augments) {
      for (const [k, v] of Object.entries(pack.augments[id].mods) as [keyof StatBlock, number][]) {
        expected[k] = (expected[k] ?? 0) + v;
      }
    }
    expect(rs.mods).toEqual(expected);
    expect(Object.keys(expected).length).toBeGreaterThan(0);
  });

  it('a loss ends the run as lost', () => {
    const rng = makeRng(1);
    const rs = onBattleEnd(startRun(RUN, party, pack, rng), 'lose', {}, pack, rng);
    expect(rs.status).toBe('lost');
    expect(() => onBattleEnd(rs, 'win', {}, pack, rng)).toThrow();
  });

  it('a win that leaves no member alive before the last battle ends the run as lost (R31)', () => {
    const rng = makeRng(1);
    const rs = onBattleEnd(startRun(RUN, party, pack, rng), 'win', { kai: 0, ren: 0 }, pack, rng);
    expect(rs).toMatchObject({ status: 'lost', index: 0, offer: [] });
  });

  it('a win that leaves no member alive in the last battle still wins the run (R31)', () => {
    const rng = makeRng(1);
    let rs = startRun(RUN, party, pack, rng);
    rs = { ...rs, index: runDef.battles.length - 1 };
    rs = onBattleEnd(rs, 'win', { kai: 0, ren: 0 }, pack, rng);
    expect(rs.status).toBe('won');
  });

  it('a win with one member left alive goes on (R31 only stops an empty party)', () => {
    const rng = makeRng(1);
    const rs = onBattleEnd(startRun(RUN, party, pack, rng), 'win', { kai: 0, ren: 3 }, pack, rng);
    expect([rs.status, rs.index]).toEqual(['pick', 1]);
  });

  it('offers only the remaining candidates when fewer than augmentChoices are left', () => {
    const ids = Object.keys(pack.augments).sort();
    const rs0 = startRun(RUN, party, pack, makeRng(1));
    const rs = offerAugments({ ...rs0, augments: ids.slice(0, ids.length - 2) }, pack, makeRng(1));
    expect(rs.status).toBe('pick');
    expect([...rs.offer].sort()).toEqual(ids.slice(-2));
  });

  it('skips the pick when no augments are left', () => {
    const ids = Object.keys(pack.augments);
    const rs0 = startRun(RUN, party, pack, makeRng(1));
    const rs = offerAugments({ ...rs0, augments: ids }, pack, makeRng(1));
    expect(rs.status).toBe('battle');
    expect(rs.offer).toEqual([]);
  });

  it('throws on a pick outside the offer or outside the pick state', () => {
    const rng = makeRng(1);
    let rs = startRun(RUN, party, pack, rng);
    expect(() => pickAugment(rs, Object.keys(pack.augments)[0], pack)).toThrow();
    rs = onBattleEnd(rs, 'win', hpAll(rs), pack, rng);
    const outside = Object.keys(pack.augments).find((id) => !rs.offer.includes(id))!;
    expect(() => pickAugment(rs, outside, pack)).toThrow();
  });

  it('offers are deterministic per seed, unique and exclude owned augments', () => {
    const a = playWin(7);
    const b = playWin(7);
    expect(a).toEqual(b);
    const rs0 = startRun(RUN, party, pack, makeRng(5));
    const o1 = offerAugments(rs0, pack, makeRng(5));
    const o2 = offerAugments(rs0, pack, makeRng(5));
    expect(o1.offer).toEqual(o2.offer);
    expect(new Set(o1.offer).size).toBe(o1.offer.length);
    const owned = o1.offer[0];
    const o3 = offerAugments({ ...rs0, augments: [owned] }, pack, makeRng(5));
    expect(o3.offer).not.toContain(owned);
  });

  it('rejects bad parties and unknown ids', () => {
    const rng = makeRng(1);
    expect(() => startRun(RUN, Array(defaultTuning.partyMax + 1).fill('kai'), pack, rng)).toThrow();
    expect(() => startRun(RUN, [], pack, rng)).toThrow();
    expect(() => startRun(RUN, ['nobody'], pack, rng)).toThrow();
    expect(() => startRun('nope', party, pack, rng)).toThrow();
  });

  it('does not mutate its inputs', () => {
    const rng = makeRng(1);
    const rs = startRun(RUN, party, pack, rng);
    const snap = structuredClone(rs);
    onBattleEnd(rs, 'win', hpAll(rs), pack, rng);
    expect(rs).toEqual(snap);
  });
});

describe('finishRun', () => {
  it('won: pays currency, exp and affection to each party member, records the quest once', () => {
    const p = newProgress(pack);
    const rs = playWin(1);
    const out = finishRun(rs, p, pack);
    expect(out.currency).toBe(p.currency + runDef.rewards.currency);
    for (const c of party) expect(out.exp[c]).toBe(p.exp[c] + runDef.rewards.exp);
    for (const c of party) expect(out.affection[c]).toBe((p.affection[c] ?? 0) + defaultTuning.winAffection);
    expect(out.exp.haru).toBe(p.exp.haru);
    expect(out.affection.haru).toBe(p.affection.haru);
    expect(out.questsDone).toEqual([runDef.completesQuest]);
    expect(finishRun(rs, out, pack).questsDone).toEqual([runDef.completesQuest]);
    expect(p.currency).toBe(0);
    expect(JSON.stringify(out)).not.toMatch(/augment/i);
    // The hunt's record (통합 할 일 15) is the one key a win adds.
    expect(Object.keys(out).sort()).toEqual([...Object.keys(p), 'hunts'].sort());
  });

  it('lost: floor(exp * loseExpRatio), no currency, no affection, no quest', () => {
    const p = newProgress(pack);
    const rng = makeRng(1);
    const rs = onBattleEnd(foughtBattle(startRun(RUN, party, pack, rng), {}), 'lose', {}, pack, rng);
    const out = finishRun(rs, p, pack);
    const gain = Math.floor(runDef.rewards.exp * defaultTuning.loseExpRatio);
    for (const c of party) expect(out.exp[c]).toBe(p.exp[c] + gain);
    expect(out.affection).toEqual(p.affection);
    expect(out.currency).toBe(p.currency);
    expect(out.questsDone).toEqual([]);
    expect(out.careLeft).toBe(defaultTuning.careMax);
  });

  // Review 2026-12-22 (전투 전 포기 보상): 포기 → 다시 토벌 over and over paid the lost exp and
  // refilled the care chances each time without a single battle.
  it('given up before any battle: pays nothing and refills no care chance', () => {
    const p = { ...newProgress(pack), careLeft: 0 };
    const rng = makeRng(1);
    const out = finishRun(onBattleEnd(startRun(RUN, party, pack, rng), 'lose', {}, pack, rng), p, pack);
    expect(out).toEqual(p);
  });

  it('given up after a battle won: the lost exp and the care refill as for any lost run', () => {
    const p = { ...newProgress(pack), careLeft: 0 };
    const rng = makeRng(1);
    const first = foughtBattle(startRun(RUN, party, pack, rng), {});
    const won = onBattleEnd(first, 'win', hpAll(first), pack, rng);
    const rs = pickAugment(won, won.offer[0], pack);
    expect(rs.fought).toBe(1);
    const out = finishRun(onBattleEnd(rs, 'lose', {}, pack, rng), p, pack);
    for (const c of party) expect(out.exp[c]).toBe(p.exp[c] + Math.floor(runDef.rewards.exp * defaultTuning.loseExpRatio));
    expect(out.careLeft).toBe(defaultTuning.careMax);
  });

  it('throws unless the run is over', () => {
    expect(() => finishRun(startRun(RUN, party, pack, makeRng(1)), newProgress(pack), pack)).toThrow();
  });

  // The hunt record (spec 2026-12-26-battle-teaching §5): 연패 도움 reads how many runs of a hunt
  // were lost in a row.
  describe('hunt record', () => {
    /** A run of RUN lost in its first battle (it was fought). */
    const lostRun = (seed = 1): RunState => {
      const rng = makeRng(seed);
      return onBattleEnd(foughtBattle(startRun(RUN, party, pack, rng), {}), 'lose', {}, pack, rng);
    };

    it('counts a lost run, and a second one in a row', () => {
      // Arrange
      const p = newProgress(pack);

      // Act
      const once = finishRun(lostRun(), p, pack);
      const twice = finishRun(lostRun(2), once, pack);

      // Assert
      expect(once.hunts).toEqual({ [RUN]: { lost: 1 } });
      expect(twice.hunts).toEqual({ [RUN]: { lost: 2 } });
      expect('hunts' in p).toBe(false);
    });

    it('sets the count back to 0 on a win and counts the clear, keeping the other hunts and keys it does not know', () => {
      // Arrange: the run counted no rounds (no tally), so it earns no medal and sets no best.
      const p = { ...newProgress(pack), hunts: { [RUN]: { lost: 2, clears: 4, later: 'x' }, other: { lost: 1 } } };

      // Act
      const out = finishRun(playWin(1), p, pack);

      // Assert
      expect(out.hunts).toEqual({ [RUN]: { lost: 0, clears: 5, medals: [], later: 'x' }, other: { lost: 1 } });
      expect(p.hunts[RUN].lost).toBe(2);
    });

    it('makes the record for a win when the hunt has none', () => {
      // Arrange
      const p = newProgress(pack);

      // Act
      const out = finishRun(playWin(1), p, pack);

      // Assert
      expect(out.hunts).toEqual({ [RUN]: { lost: 0, clears: 1, medals: [] } });
    });

    it('does not count a run given up before any battle', () => {
      // Arrange
      const p = { ...newProgress(pack), hunts: { [RUN]: { lost: 1 } } };
      const rng = makeRng(1);

      // Act
      const out = finishRun(onBattleEnd(startRun(RUN, party, pack, rng), 'lose', {}, pack, rng), p, pack);

      // Assert
      expect(out.hunts).toEqual({ [RUN]: { lost: 1 } });
    });
  });
});

describe('alliesFor', () => {
  it('excludes 0-hp members, uses carried hp and run mods', () => {
    const p = newProgress(pack);
    const rs0: RunState = { ...startRun(RUN, party, pack, makeRng(1)), mods: { atk: 3 }, partyHp: { kai: 0, ren: 4 } };
    expect(alliesFor(rs0, p, pack).map((a) => a.defId)).toEqual(['ren']);
    const a = alliesFor(rs0, p, pack)[0];
    expect(a.hp).toBe(4);
    expect(a.stats).toEqual(effectiveStats('ren', p, pack, { atk: 3 }));
    const fresh: RunState = { ...rs0, partyHp: {} };
    const all = alliesFor(fresh, p, pack);
    expect(all.map((x) => x.defId)).toEqual(party);
    expect(all[0].hp).toBe(all[0].stats.hp);
  });
});


describe('hpAfterBattle', () => {
  it('gives every party member an explicit hp: survivors their hp, the fallen 0', () => {
    const rs = startRun(RUN, ['kai', 'ren', 'doyun'], pack, makeRng(1));
    const hp = hpAfterBattle(rs, [{ defId: 'kai', hp: 37 }, { defId: 'ren', hp: 0 }, { defId: 'doyun', hp: 120 }]);
    expect(hp).toEqual({ kai: 37, ren: 0, doyun: 120 });
  });

  it('keeps a member who sat the battle out (fallen earlier) at 0, never back to full', () => {
    const rs: RunState = { ...startRun(RUN, ['kai', 'ren'], pack, makeRng(1)), partyHp: { kai: 0, ren: 50 } };
    const hp = hpAfterBattle(rs, [{ defId: 'ren', hp: 44 }]);
    expect(hp).toEqual({ kai: 0, ren: 44 });
    // Carried into the next battle: the fallen member stays out, the survivor keeps its hp.
    const next = onBattleEnd(rs, 'win', hp, pack, makeRng(1));
    expect(alliesFor(next, newProgress(pack), pack).map((a) => [a.defId, a.hp])).toEqual([['ren', 44]]);
  });
});

describe('ultimate gauge across a run (spec battle-ultimate §1, R8)', () => {
  it('a new run starts with every gauge at 0', () => {
    const rs = startRun(RUN, party, pack, makeRng(1));
    expect(rs.partyUlt).toEqual({});
    expect(alliesFor(rs, newProgress(pack), pack).map((a) => a.ult)).toEqual([0, 0]);
  });

  it('a won battle carries each gauge into the next battle of the run, like hp', () => {
    const rng = makeRng(1);
    const rs0 = startRun(RUN, party, pack, rng);
    const ult = ultAfterBattle(rs0, [{ defId: 'kai', ult: 75 }, { defId: 'ren', ult: 100 }]);
    expect(ult).toEqual({ kai: 75, ren: 100 });
    const rs = onBattleEnd(rs0, 'win', hpAll(rs0), pack, rng, ult);
    expect(rs.partyUlt).toEqual({ kai: 75, ren: 100 });
    expect(alliesFor(rs, newProgress(pack), pack).map((a) => [a.defId, a.ult])).toEqual([['kai', 75], ['ren', 100]]);
  });

  it('keeps the gauge of a member who sat the battle out (fallen earlier), as the fallen keep theirs', () => {
    const rs: RunState = { ...startRun(RUN, ['kai', 'ren', 'doyun'], pack, makeRng(1)), partyHp: { kai: 0, ren: 50, doyun: 0 }, partyUlt: { kai: 60, ren: 20 } };
    // kai and doyun fell in an earlier battle, so only ren fought this one; doyun fell with an empty gauge.
    const ult = ultAfterBattle(rs, [{ defId: 'ren', ult: 45 }]);
    expect(ult).toEqual({ kai: 60, ren: 45, doyun: 0 });
    const next = onBattleEnd(rs, 'win', hpAfterBattle(rs, [{ defId: 'ren', hp: 44 }]), pack, makeRng(1), ult);
    expect(next.partyUlt).toEqual({ kai: 60, ren: 45, doyun: 0 });
  });

  it('a won battle that passes no gauges keeps the ones carried in', () => {
    const rng = makeRng(1);
    const rs0: RunState = { ...startRun(RUN, party, pack, rng), partyUlt: { kai: 40 } };
    const rs = onBattleEnd(rs0, 'win', hpAll(rs0), pack, rng);
    expect(rs.partyUlt).toEqual({ kai: 40 });
  });

  it('a missing key is an empty gauge, and the next run starts from 0 again', () => {
    const rs: RunState = { ...startRun(RUN, party, pack, makeRng(1)), partyUlt: { kai: 100 } };
    expect(alliesFor(rs, newProgress(pack), pack).map((a) => a.ult)).toEqual([100, 0]);
    expect(startRun(RUN, party, pack, makeRng(1)).partyUlt).toEqual({});
  });
});
