// Vitest: how a change of progress moves a companion toward his next 결속 장면 (통합 할 일 5): the
// member a won run took furthest (the result's 다음 결속 block), what one 강화 does to his scenes
// (the upgrade popup's line) and which stats his next scene still asks for (the party screen's marks).
import { describe, expect, it } from 'vitest';
import { nextBond, statsFor } from '../../../src/core/bond';
import { bondRise, statsAsked, upgradeBond } from '../../../src/core/bondChange';
import { completeScene, newProgress, type Progress } from '../../../src/core/progress';
import { buyUpgrade } from '../../../src/core/stats';
import type { ContentPack } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';

const pack = loadTestPack();
/** The event clock's moment for a pack with no season events: any moment reads the same. */
const NOW = Date.UTC(2027, 0, 1);
const withAffection = (p: Progress, char: string, n: number): Progress => ({ ...p, affection: { ...p.affection, [char]: n } });
/** kai with kai_adult_1 seen (atk 18 + its 3 = 21): kai_adult_2 asks that scene (met) and atk 25. */
const pastFirst = (): Progress => completeScene(withAffection({ ...newProgress(pack), questsDone: ['q_ch1_hunt1'], currency: 1000 }, 'kai', 10), pack.scenes.kai_adult_1);
/** One atk 강화 for kai (+2), as the party screen would buy it. */
const atkUp = (p: Progress, pk: ContentPack = pack): Progress => {
  const next = buyUpgrade(p, 'kai', 'atk', pk);
  if ('error' in next) throw new Error(next.error);
  return next;
};

describe('bondRise', () => {
  it('names the member whose next scene went forward the most, with its ratios and first unmet condition', () => {
    // Arrange: a new game at kai affection 5 (kai_adult_1 a quarter of the way), and the hunt's quest done after.
    const before = withAffection(newProgress(pack), 'kai', 5);
    const after = { ...before, questsDone: ['q_ch1_hunt1'] };

    // Act
    const r = bondRise(pack, before, after, ['ren', 'kai'], NOW);

    // Assert: ren has no scene; kai's goes from 0.25 to 0.75, affection still short.
    expect(r).toMatchObject({ char: 'kai', sceneId: 'kai_adult_1', title: '카이 · 1단계', met: 1, total: 2, next: '카이 호감도 10 이상 (현재 5)' });
    expect(r!.before).toBeCloseTo(0.25);
    expect(r!.after).toBeCloseTo(0.75);
  });

  it('is null when nobody went forward, and leaves out a scene the caller already shows', () => {
    const before = withAffection(newProgress(pack), 'kai', 5);
    expect(bondRise(pack, before, before, ['kai'], NOW)).toBeNull();
    const after = { ...before, questsDone: ['q_ch1_hunt1'] };
    expect(bondRise(pack, before, after, ['kai'], NOW, new Set(['kai_adult_1']))).toBeNull();
  });

  it('takes the larger rise, and on a tie the first in party order', () => {
    // Arrange: a pack where ren has a scene too, which asks the hunt's quest and ren affection 10.
    const pk = structuredClone(pack);
    pk.scenes.ren_adult_1 = {
      ...structuredClone(pk.scenes.kai_adult_1), id: 'ren_adult_1', char: 'ren',
      requires: [{ kind: 'quest', id: 'q_ch1_hunt1' }, { kind: 'affection', char: 'ren', gte: 10 }],
    };
    const before = newProgress(pk);
    const quest = { ...before, questsDone: ['q_ch1_hunt1'] };

    // Act / Assert: kai affection 0 → 5 (+0.25) beats ren's nothing; the quest moves both by 0.5.
    expect(bondRise(pk, before, withAffection(before, 'kai', 5), ['ren', 'kai'], NOW)?.char).toBe('kai');
    expect(bondRise(pk, before, quest, ['ren', 'kai'], NOW)?.char).toBe('ren');
    expect(bondRise(pk, before, quest, ['kai', 'ren'], NOW)?.char).toBe('kai');
    expect(bondRise(pk, before, withAffection(quest, 'ren', 5), ['kai', 'ren'], NOW)?.char).toBe('ren');
  });
});

describe('upgradeBond', () => {
  it('says opens when the 강화 opens one of his scenes', () => {
    // Arrange: atk 23 after one 강화; the next one takes it to 25, which kai_adult_2 asks.
    const before = atkUp(pastFirst());

    // Act
    const r = upgradeBond(pack, before, atkUp(before), 'kai', NOW);

    // Assert
    expect(r).toEqual({ kind: 'opens', sceneId: 'kai_adult_2', title: '카이 · 2단계' });
  });

  it('says meets when the 강화 meets a condition of his next scene that others still keep shut', () => {
    // Arrange: kai_adult_1 asks the quest, affection 10 and (here) atk 20; kai has none of them.
    const pk = structuredClone(pack);
    pk.scenes.kai_adult_1.requires.push({ kind: 'stat', char: 'kai', stat: 'atk', gte: 20 });
    const before = { ...newProgress(pk), currency: 1000 };

    // Act
    const r = upgradeBond(pk, before, atkUp(before, pk), 'kai', NOW);

    // Assert
    expect(r).toEqual({ kind: 'meets', sceneId: 'kai_adult_1', title: '카이 · 1단계', condition: '카이 공격력 20 이상' });
  });

  it('is null when the 강화 only gets closer, and for a character with no scene', () => {
    const p = pastFirst();
    expect(upgradeBond(pack, p, atkUp(p), 'kai', NOW)).toBeNull(); // 21 → 23 of 25
    const ren = { ...newProgress(pack), currency: 1000 };
    const up = buyUpgrade(ren, 'ren', 'atk', pack);
    expect('error' in up).toBe(false);
    expect(upgradeBond(pack, ren, up as Progress, 'ren', NOW)).toBeNull();
  });
});

describe('statsAsked', () => {
  it('lists the stats his next scene still asks of him, with the value', () => {
    const p = pastFirst();
    const goal = nextBond(pack, p, statsFor(pack, p), 'kai', NOW);
    expect(statsAsked(pack, goal, 'kai')).toEqual([{ stat: 'atk', target: '25' }]);
  });

  it('drops a stat once it is met, and is empty with no scene', () => {
    const p = atkUp(atkUp(pastFirst()));
    expect(statsAsked(pack, nextBond(pack, p, statsFor(pack, p), 'kai', NOW), 'kai')).toEqual([]);
    expect(statsAsked(pack, null, 'kai')).toEqual([]);
  });
});
