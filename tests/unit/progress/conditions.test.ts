import { describe, expect, it } from 'vitest';
import { loadTestPack } from '../fixtures/pack';
import { conditionMet, evaluate } from '../../../src/core/conditions';
import { completeScene, newProgress, PROGRESS_VERSION } from '../../../src/core/progress';
import { defaultTuning, tuningFrom } from '../../../src/core/tuning';
import type { Condition, StatBlock } from '../../../src/core/types';

const pack = loadTestPack();
const statsOf = (char: string): StatBlock => ({ ...pack.characters[char].base });

describe('newProgress', () => {
  it('starts from the pack roster and tuning', () => {
    const ids = Object.keys(pack.characters);
    const p = newProgress(pack);
    expect(p.version).toBe(PROGRESS_VERSION);
    expect(p.chapter).toBe('ch1');
    expect(p.roster).toEqual(ids);
    expect(p.party).toEqual(ids.slice(0, defaultTuning.partyMax)); // every character here has joined from the start
    expect(p.currency).toBe(0);
    expect(p.affection[ids[0]]).toBe(0);
    expect(p.exp[ids[0]]).toBe(0);
    for (const id of ids) {
      const first = pack.characters[id].outfits.find((o) => o.requires.length === 0);
      expect(p.outfit[id]).toBe(first?.id);
    }
  });

  it('takes the start chapter from injected tuning', () => {
    const p = newProgress(pack, tuningFrom({ meta: { startChapter: 'ch9' } }));
    expect(p.chapter).toBe('ch9');
  });
});

describe('evaluate', () => {
  it('is ok for empty conditions', () => {
    expect(evaluate([], newProgress(pack), statsOf)).toEqual({ ok: true, missing: [] });
  });

  it('reports affection 9 vs gte 10 as missing, 10 as met', () => {
    const cond: Condition = { kind: 'affection', char: 'kai', gte: 10 };
    const p = newProgress(pack);
    p.affection.kai = 9;
    expect(evaluate([cond], p, statsOf)).toEqual({ ok: false, missing: [cond] });
    p.affection.kai = 10;
    expect(evaluate([cond], p, statsOf).ok).toBe(true);
  });

  it('treats absent affection as 0', () => {
    const p = newProgress(pack);
    delete p.affection.kai;
    expect(evaluate([{ kind: 'affection', char: 'kai', gte: 1 }], p, statsOf).ok).toBe(false);
  });

  it('judges stat conditions by statsOf', () => {
    const cond: Condition = { kind: 'stat', char: 'kai', stat: 'atk', gte: 25 };
    const p = newProgress(pack);
    expect(evaluate([cond], p, statsOf).ok).toBe(false);
    expect(evaluate([cond], p, () => ({ ...statsOf('kai'), atk: 25 })).ok).toBe(true);
  });

  it('checks quest, flag and sceneSeen and returns missing in input order', () => {
    const conds: Condition[] = [
      { kind: 'quest', id: 'q' },
      { kind: 'flag', id: 'f' },
      { kind: 'sceneSeen', id: 's' },
    ];
    const p = newProgress(pack);
    expect(evaluate(conds, p, statsOf).missing).toEqual(conds);
    p.flags.push('f');
    expect(evaluate(conds, p, statsOf).missing).toEqual([conds[0], conds[2]]);
    p.questsDone.push('q');
    p.seenScenes.push('s');
    expect(evaluate(conds, p, statsOf).ok).toBe(true);
  });
});

describe('conditionMet', () => {
  it('judges each kind of condition on its own, the way evaluate does', () => {
    const p = newProgress(pack);
    const conds: Condition[] = [
      { kind: 'quest', id: 'q' },
      { kind: 'flag', id: 'f' },
      { kind: 'sceneSeen', id: 's' },
      { kind: 'affection', char: 'kai', gte: 10 },
      { kind: 'stat', char: 'kai', stat: 'atk', gte: 25 },
    ];
    for (const c of conds) expect(conditionMet(c, p, statsOf), c.kind).toBe(false);
    p.questsDone.push('q');
    p.flags.push('f');
    p.seenScenes.push('s');
    p.affection.kai = 10;
    const strong = (): StatBlock => ({ ...statsOf('kai'), atk: 25 });
    for (const c of conds) expect(conditionMet(c, p, strong), c.kind).toBe(true);
    expect(evaluate(conds, p, strong).ok).toBe(true);
  });
});

describe('completeScene', () => {
  const adult1 = pack.scenes.kai_adult_1;

  it('records the scene and applies the bonus once', () => {
    const p = newProgress(pack);
    const once = completeScene(p, adult1);
    expect(once.seenScenes).toEqual(['kai_adult_1']);
    expect(once.sceneBonuses.kai).toEqual({ atk: 3 });
    const twice = completeScene(once, adult1);
    expect(twice).toEqual(once);
    expect(twice.sceneBonuses.kai).toEqual({ atk: 3 });
  });

  it('does not mutate its input', () => {
    const p = newProgress(pack);
    const snapshot = structuredClone(p);
    completeScene(p, adult1);
    expect(p).toEqual(snapshot);
  });

  it('sums bonuses per stat, dedupes flags and adds affection', () => {
    const p = newProgress(pack);
    p.flags.push('f1');
    p.sceneBonuses.kai = { atk: 2, hp: 5 };
    p.affection.kai = 4;
    const scene = {
      ...adult1,
      id: 'extra',
      onComplete: {
        statBonus: { char: 'kai', mods: { atk: 3, def: 1 } },
        setFlags: ['f1', 'f2'],
        affection: { char: 'kai', delta: 6 },
      },
    };
    const out = completeScene(p, scene);
    expect(out.sceneBonuses.kai).toEqual({ atk: 5, hp: 5, def: 1 });
    expect(out.flags).toEqual(['f1', 'f2']);
    expect(out.affection.kai).toBe(10);
  });
});
