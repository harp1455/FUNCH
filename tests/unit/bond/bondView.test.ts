// Vitest: the words of the care room's bond block, its 과열 진정 choice and the story's first-view
// reward panel (통합 할 일 5; src/core/bondView.ts).
import { describe, expect, it } from 'vitest';
import { nextBond, statsFor } from '../../../src/core/bond';
import { BOND_TEXT, bondMissing, bondReward, callGains, calmEffect, calmNote, nextBondLine, stageLabel } from '../../../src/core/bondView';
import { completeScene, newProgress, type Progress } from '../../../src/core/progress';
import { firstViewHeat } from '../../../src/core/story';
import type { ContentPack } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';

const pack = loadTestPack();
/** Any moment: the fixture pack has no season events. */
const NOW = Date.UTC(2027, 0, 1);
const goalOf = (p: Progress, pk: ContentPack = pack) => nextBond(pk, p, statsFor(pk, p), 'kai', NOW)!;

describe('bondMissing', () => {
  it('lists the unmet conditions in data order, a numeric one with its current value', () => {
    // Arrange: a new game — kai_adult_1 asks quest q_ch1_hunt1 and affection 10, neither met.
    const p = { ...newProgress(pack), affection: { ...newProgress(pack).affection, kai: 5 } };

    // Act
    const lines = bondMissing(pack, goalOf(p));

    // Assert
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^퀘스트: /);
    expect(lines[1]).toBe('카이 호감도 10 이상 (현재 5)');
  });

  it('lists no more than asked, and nothing once every condition is met', () => {
    const p = newProgress(pack);
    expect(bondMissing(pack, goalOf(p), 1)).toHaveLength(1);
    const open = { ...p, questsDone: ['q_ch1_hunt1'], affection: { ...p.affection, kai: 10 } };
    expect(bondMissing(pack, goalOf(open))).toEqual([]);
  });

  it('puts a stand-in\'s reason first, so the block says why it waits', () => {
    // Arrange: kai's first scene stands in for content this boot does not have.
    const pk = structuredClone(pack);
    pk.scenes.kai_adult_1.standIn = 'missing';
    const p = newProgress(pk);

    // Act
    const lines = bondMissing(pk, goalOf(p, pk));

    // Assert: the reason, then the first of his own unmet conditions.
    expect(lines).toEqual(['콘텐츠를 받으면 열립니다', expect.stringMatching(/^퀘스트: /)]);
  });
});

describe('nextBondLine', () => {
  it('names the goal and how many conditions are met, or says none is left', () => {
    const p = { ...newProgress(pack), questsDone: ['q_ch1_hunt1'], affection: { ...newProgress(pack).affection, kai: 10 } };
    const seen = completeScene(p, pack.scenes.kai_adult_1);
    expect(nextBondLine(goalOf(seen))).toBe('다음 결속: 카이 · 2단계, 조건 1/2');
    expect(nextBondLine(null)).toBe(BOND_TEXT.none);
  });
});

describe('calmEffect and calmNote', () => {
  it('say the calm releases 히트 to 0 and adds the tuning\'s affection, without a middle-dot list', () => {
    expect(calmEffect(6)).toBe('히트 0, 호감도 +6');
    expect(calmEffect(0)).toBe('히트 0, 호감도 +0');
    expect(calmNote(6)).toBe('어느 쪽을 골라도 히트를 풀어 줘요. 히트 0, 호감도 +6');
    expect(calmNote(6)).not.toContain('피로');
    expect(calmNote(6)).not.toContain('·');
    expect(calmNote(6)).not.toContain('—');
  });
});

describe('stageLabel', () => {
  it('is the stage, else the title, else the id', () => {
    expect(stageLabel(pack.scenes.kai_adult_1)).toBe('1단계');
    expect(stageLabel({ id: 'x', title: '외전' })).toBe('외전');
    expect(stageLabel({ id: 'x' })).toBe('x');
  });
});

describe('BOND_TEXT', () => {
  it('keeps the new on-screen words short and free of the long dash and middle-dot lists', () => {
    for (const text of Object.values(BOND_TEXT)) {
      expect(text.length).toBeLessThanOrEqual(22);
      expect(text).not.toContain('—');
      expect(text).not.toContain('·');
    }
  });
});

describe('bondReward', () => {
  const open = { ...newProgress(pack), questsDone: ['q_ch1_hunt1'], affection: { ...newProgress(pack).affection, kai: 10 } };
  const seen = completeScene(open, pack.scenes.kai_adult_1);

  it('shows a first view\'s gains and the next goal on the progress it made', () => {
    // Act
    const r = bondReward(pack, pack.scenes.kai_adult_1, { firstView: true, calm: null }, goalOf(seen));

    // Assert
    expect(r).toEqual({ title: '카이 · 1단계', gains: ['카이 공격력 +3'], calm: null, next: '다음 결속: 카이 · 2단계, 조건 1/2' });
  });

  it('shows the calm on a replay that calmed him, and nothing on a plain replay', () => {
    expect(bondReward(pack, pack.scenes.kai_adult_1, { firstView: false, calm: 6 }, goalOf(seen)))
      .toMatchObject({ gains: [], calm: '히트 0, 호감도 +6' });
    expect(bondReward(pack, pack.scenes.kai_adult_1, { firstView: false, calm: null }, goalOf(seen))).toBeNull();
  });

  it('adds a row when a first view released his 히트 outside a calm, and none on a calm or a replay', () => {
    const scene = pack.scenes.kai_adult_1;
    expect(bondReward(pack, scene, { firstView: true, calm: null, released: true }, goalOf(seen)))
      .toMatchObject({ gains: ['카이 공격력 +3', '카이 히트 0'], calm: null });
    expect(bondReward(pack, scene, { firstView: true, calm: 6, released: true }, goalOf(seen)))
      .toMatchObject({ gains: ['카이 공격력 +3'], calm: '히트 0, 호감도 +6' });
    expect(bondReward(pack, scene, { firstView: false, calm: null, released: true }, goalOf(seen))).toBeNull();
    const bare = { ...scene, onComplete: {} };
    expect(bondReward(pack, bare, { firstView: true, calm: null, released: true }, null)).toMatchObject({ gains: ['카이 히트 0'] });
  });

  it('lists an onComplete.heat among a first view\'s gains', () => {
    const ep = { id: 'ep_kai', kind: 'episode' as const, char: 'kai', requires: [], script: 'ep_kai', onComplete: { heat: { char: 'kai', delta: 40 } } };
    expect(bondReward(pack, ep, { firstView: true, calm: null }, null)).toMatchObject({ gains: ['카이 히트 +40'] });
    expect(bondReward(pack, { ...ep, onComplete: { heat: { char: 'ren', delta: -20 } } }, { firstView: true, calm: null }, null))
      .toMatchObject({ gains: ['렌 히트 -20'] });
  });

  it('shows the 히트 a heat list actually changed, one row per character, then the release row', () => {
    // Arrange: an attack on kai whose rescue also releases ren; ren had only 15, kai's −10 moves nothing after his release.
    const ep = {
      id: 'ep_kai', kind: 'episode' as const, char: 'kai', requires: [], script: 'ep_kai', episode: { type: 'attack' as const },
      onComplete: { heat: [{ char: 'kai', delta: -10 }, { char: 'ren', delta: -100 }] },
    };
    const p = { ...newProgress(pack), fatigue: { kai: 70, ren: 15 } };

    // Act
    const r = bondReward(pack, ep, { firstView: true, calm: null, released: true, heat: firstViewHeat(p, ep, { overheatAt: 100 }) }, null);
    const none = bondReward(pack, ep, { firstView: true, calm: null, released: false, heat: firstViewHeat({ ...p, fatigue: {} }, ep, { overheatAt: 100 }) }, null);

    // Assert
    expect(r).toMatchObject({ gains: ['렌 히트 -15', '카이 히트 0'] });
    expect(none).toBeNull();
  });

  it('shows an episode of one companion\'s first-view affection, and nothing for an episode of no one (통합 8)', () => {
    // Arrange
    const ep = { id: 'ep_kai', kind: 'episode' as const, char: 'kai', requires: [], script: 'ep_kai', onComplete: { affection: { char: 'kai', delta: 2 } } };
    const pk = { ...pack, scenes: { ...pack.scenes, ep_kai: ep }, scripts: { ...pack.scripts, ep_kai: [{ text: 'x', end: true }] } };

    // Act
    const mine = bondReward(pk, ep, { firstView: true, calm: null }, null);
    const nobody = bondReward(pk, { ...ep, char: undefined }, { firstView: true, calm: null }, null);

    // Assert
    expect(mine).toMatchObject({ title: '카이 이벤트', gains: ['카이 호감도 +2'], calm: null });
    expect(nobody).toBeNull();
  });

  it('shows nothing for a story scene, nor for a first view that gives nothing', () => {
    const story = Object.values(pack.scenes).find((s) => s.kind === 'story')!;
    expect(bondReward(pack, story, { firstView: true, calm: 6 }, null)).toBeNull();
    const bare = { ...pack.scenes.kai_adult_1, onComplete: {} };
    expect(bondReward(pack, bare, { firstView: true, calm: null }, null)).toBeNull();
    expect(bondReward(pack, bare, { firstView: true, calm: 6 }, null)).toMatchObject({ gains: [], next: BOND_TEXT.none });
  });
});

describe('callGains', () => {
  const T = { overheatAt: 100 };
  const open = { ...newProgress(pack), questsDone: ['q_ch1_hunt1'], affection: { ...newProgress(pack).affection, kai: 10 } };

  it('says what the reward panel will: the gains, then the release of his 히트 when he has some', () => {
    // Arrange: kai at 40 히트, and the scene opened by a 강화 releases him on its first view.
    const scene = pack.scenes.kai_adult_1;
    const hot = { ...open, fatigue: { kai: 40 } };

    // Act
    const gains = callGains(pack, hot, scene, T);
    const panel = bondReward(pack, scene, { firstView: true, calm: null, released: true, heat: firstViewHeat(hot, scene, T) }, null);

    // Assert
    expect(gains).toEqual(['카이 공격력 +3', '카이 히트 0']);
    expect(gains).toEqual(panel!.gains);
  });

  it('adds no release when he has no 히트, for a scene already seen, or a stand-in', () => {
    const scene = pack.scenes.kai_adult_1;
    const hot = { ...open, fatigue: { kai: 40 } };
    expect(callGains(pack, open, scene, T)).toEqual(['카이 공격력 +3']);
    expect(callGains(pack, completeScene(hot, scene), scene, T)).toEqual(['카이 공격력 +3']);
    expect(callGains(pack, hot, { ...scene, standIn: 'missing' }, T)).toEqual(['카이 공격력 +3']);
  });
});
