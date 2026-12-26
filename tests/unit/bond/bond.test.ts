// Vitest: a companion's next 결속 장면 counted over every kind of condition (통합 할 일 5; critique
// 9, 새4), the scenes a change of progress just opened, the scenes a 과열 진정 may replay, and what
// a scene gives the first time it is seen.
import { describe, expect, it } from 'vitest';
import { bondEntries, bondsOpened, conditionRatio, firstViewGains, nextBond, replayable, statsFor } from '../../../src/core/bond';
import { eventTime } from '../../../src/core/events';
import { mergePacks } from '../../../src/core/packMerge';
import { completeScene, newProgress, type Progress } from '../../../src/core/progress';
import { firstViewHeat } from '../../../src/core/story';
import type { ContentPack, SceneDef } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

const pack = loadTestPack();
/** The event clock's moment for a pack with no season events: any moment reads the same. */
const NOW = Date.UTC(2027, 0, 1);
const next = (p: Progress, char = 'kai', pk: ContentPack = pack, now = NOW) => nextBond(pk, p, statsFor(pk, p), char, now);
const withAffection = (p: Progress, char: string, n: number): Progress => ({ ...p, affection: { ...p.affection, [char]: n } });

describe('nextBond', () => {
  it('is the first unseen adult scene by stage, with every condition and how far along', () => {
    // Arrange: a new game — kai_adult_1 asks quest q_ch1_hunt1 and affection 10.
    const p = withAffection(newProgress(pack), 'kai', 5);

    // Act
    const g = next(p);

    // Assert: the quest is unmet (0) and affection is half way (0.5): a quarter of the way in all.
    expect(g).toMatchObject({ sceneId: 'kai_adult_1', title: '카이 · 1단계', stage: 1, ready: false, met: 0, total: 2 });
    expect(g!.conditions.map((c) => c.met)).toEqual([false, false]);
    expect(g!.ratio).toBeCloseTo(0.25);
  });

  it('is ready once every condition is met, and moves to the next stage once seen', () => {
    const open = withAffection({ ...newProgress(pack), questsDone: ['q_ch1_hunt1'] }, 'kai', 10);
    expect(next(open)).toMatchObject({ sceneId: 'kai_adult_1', ready: true, met: 2, total: 2, ratio: 1 });

    const seen = completeScene(open, pack.scenes.kai_adult_1);
    const g = next(seen);
    // Stage 2 asks stage 1 seen (met) and atk 25: kai's 18 base + 3 from stage 1 = 21.
    expect(g).toMatchObject({ sceneId: 'kai_adult_2', ready: false, met: 1, total: 2 });
    expect(g!.conditions[1]).toMatchObject({ met: false, progress: { current: '21', target: '25' } });
  });

  it('counts a stat condition, which an affection-only bar would show as full (critique 새4)', () => {
    const open = withAffection({ ...newProgress(pack), questsDone: ['q_ch1_hunt1'] }, 'kai', 40);
    const seen = completeScene(open, pack.scenes.kai_adult_1);
    expect(next(seen)!.ratio).toBeLessThan(1);
  });

  it('is null when every scene of his is seen, and for a character with none', () => {
    const open = withAffection({ ...newProgress(pack), questsDone: ['q_ch1_hunt1'] }, 'kai', 10);
    const both = completeScene(completeScene(open, pack.scenes.kai_adult_1), pack.scenes.kai_adult_2);
    expect(next(both)).toBeNull();
    expect(next(newProgress(pack), 'ren')).toBeNull();
  });

  it('keeps a stand-in as his next scene, never ready, with its reason last', () => {
    const pk = structuredClone(pack);
    pk.scenes.kai_adult_1.standIn = 'missing';
    const open = withAffection({ ...newProgress(pk), questsDone: ['q_ch1_hunt1'] }, 'kai', 10);

    const g = next(open, 'kai', pk);

    expect(g).toMatchObject({ sceneId: 'kai_adult_1', ready: false, met: 2, total: 3 });
    expect(g!.conditions.at(-1)).toMatchObject({ met: false });
  });

  it('points at an open scene of his over a locked one that sorts first, as 과열 진정 would play it', () => {
    // Arrange: a later-stage scene of kai's that asks nothing (a season scene, say) while 1단계 is locked.
    const pk = structuredClone(pack);
    pk.scenes.kai_bonus = { ...structuredClone(pk.scenes.kai_adult_2), id: 'kai_bonus', stage: 3, requires: [] };
    const p = newProgress(pk);

    // Act
    const g = next(p, 'kai', pk);

    // Assert: the bar says he can watch it now instead of counting 1단계's conditions.
    expect(g).toMatchObject({ sceneId: 'kai_bonus', ready: true });
  });

  it('passes over an open stand-in: it stays locked, so a locked scene that sorts first is still the goal', () => {
    const pk = structuredClone(pack);
    pk.scenes.kai_bonus = { ...structuredClone(pk.scenes.kai_adult_2), id: 'kai_bonus', stage: 3, requires: [], standIn: 'missing' };
    expect(next(newProgress(pk), 'kai', pk)).toMatchObject({ sceneId: 'kai_adult_1', ready: false });
  });

  it('leaves out a season scene while its event is shut', () => {
    // Arrange: the season's adult scene (minho's) — who is it for, and is it reachable?
    const season = mergePacks([loadTestPack(), loadSeasonPack()]);
    const s = season.scenes.minho_adult_1;
    const char = s.char!;
    const p = newProgress(season);
    const opens = eventTime(season.events!.winter.opens), day = 86_400_000;

    // Act / Assert: during the event it is his next scene; before it opens it is not.
    expect(next(p, char, season, opens + day)?.sceneId).toBe('minho_adult_1');
    expect(next(p, char, season, opens - day)?.sceneId).not.toBe('minho_adult_1');
  });
});

describe('conditionRatio', () => {
  it('counts a met condition as 1, an unmet number by its own ratio and any other unmet one as 0', () => {
    expect(conditionRatio([])).toBe(1);
    expect(conditionRatio([{ text: 'a', met: true }, { text: 'b', met: false }])).toBe(0.5);
    expect(conditionRatio([{ text: 'a', met: false, progress: { ratio: 0.5, current: '5', target: '10' } }])).toBe(0.5);
  });
});

describe('bondsOpened', () => {
  it('lists the scenes a change of progress opened, only one character\'s when asked', () => {
    const before = withAffection({ ...newProgress(pack), questsDone: ['q_ch1_hunt1'] }, 'kai', 6);
    const after = withAffection(before, 'kai', 10);
    expect(bondsOpened(pack, before, after, NOW).map((e) => e.id)).toEqual(['kai_adult_1']);
    expect(bondsOpened(pack, before, after, NOW, 'kai').map((e) => e.id)).toEqual(['kai_adult_1']);
    expect(bondsOpened(pack, before, after, NOW, 'ren')).toEqual([]);
    expect(bondsOpened(pack, before, before, NOW)).toEqual([]);
  });

  it('counts only scenes on the roster, as the lobby and the gallery do', () => {
    const p = newProgress(pack);
    expect(bondEntries(pack, p, NOW).every((e) => e.char === null || p.roster.includes(e.char))).toBe(true);
  });
});

describe('replayable', () => {
  it('lists his seen adult scenes, the last seen first, without stand-ins', () => {
    const open = withAffection({ ...newProgress(pack), questsDone: ['q_ch1_hunt1'] }, 'kai', 10);
    const one = completeScene(open, pack.scenes.kai_adult_1);
    const both = completeScene({ ...one, upgradeLevels: { kai: { atk: 10 } } }, pack.scenes.kai_adult_2);
    expect(replayable(pack, open, 'kai')).toEqual([]);
    expect(replayable(pack, both, 'kai').map((s) => s.id)).toEqual(['kai_adult_2', 'kai_adult_1']);
    expect(replayable(pack, both, 'ren')).toEqual([]);

    const pk = structuredClone(pack);
    pk.scenes.kai_adult_2.standIn = 'unloaded';
    expect(replayable(pk, both, 'kai').map((s) => s.id)).toEqual(['kai_adult_1']);
  });
});

describe('firstViewGains', () => {
  it('names the stat bonus and the affection a first viewing gives', () => {
    expect(firstViewGains(pack, pack.scenes.kai_adult_1)).toEqual(['카이 공격력 +3']);
    const s = { ...pack.scenes.kai_adult_1, onComplete: { affection: { char: 'ren', delta: 2 } } };
    expect(firstViewGains(pack, s)).toEqual(['렌 호감도 +2']);
    expect(firstViewGains(pack, { ...s, onComplete: {} })).toEqual([]);
  });

  it('names onComplete.heat once per character: the data\'s changes summed, or the change a save actually takes', () => {
    // Arrange: 「첫 과열」's shape, plus a second change on the first character.
    const s: SceneDef = {
      id: 'heat_list', kind: 'story', requires: [], script: 'heat_list',
      onComplete: { heat: [{ char: 'kai', delta: 100 }, { char: 'ren', delta: -100 }, { char: 'kai', delta: -20 }] },
    };
    const p = { ...newProgress(pack), fatigue: { kai: 50, ren: 34 } };
    /** 과열 at 100: kai 50 + 100 stops at 100, then −20 leaves him at 80. */
    const T = { overheatAt: 100 };

    // Act / Assert: with no save, as the data gives it; with one, what finishStory would change (clamped).
    expect(firstViewGains(pack, s)).toEqual(['카이 히트 +80', '렌 히트 -100']);
    expect(firstViewGains(pack, s, firstViewHeat(p, s, T))).toEqual(['카이 히트 +30', '렌 히트 -34']);
    // no row for a character nothing moved, and none at all on a replay
    expect(firstViewGains(pack, s, firstViewHeat({ ...p, fatigue: { kai: 50 } }, s, T))).toEqual(['카이 히트 +30']);
    expect(firstViewGains(pack, s, firstViewHeat({ ...p, seenScenes: [s.id] }, s, T))).toEqual([]);
    expect(firstViewGains(pack, { ...s, onComplete: { heat: [{ char: 'kai', delta: 10 }, { char: 'kai', delta: -10 }] } })).toEqual([]);
  });
});

describe('statsFor', () => {
  it('reads a character the pack does not have as all zero instead of throwing', () => {
    expect(statsFor(pack, newProgress(pack))('nobody').atk).toBe(0);
    expect(statsFor(pack, newProgress(pack))('kai').atk).toBe(18);
  });
});
