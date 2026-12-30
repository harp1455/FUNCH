// Vitest: the conditions on a character's level, a hunt's wins and its medals (통합 할 일 15; spec
// 2026-12-30-hunt-records-design §1.6): how they are judged, the words and progress a locked thing
// shows for them, and the pack check that names a bad one.
import { describe, expect, it } from 'vitest';
import { conditionMet } from '../../../src/core/conditions';
import { loadBasePack } from '../../../src/core/content';
import { describeCondition, formatCondition } from '../../../src/core/labels';
import { conditionChecker } from '../../../src/core/packCheck';
import { newProgress, type Progress } from '../../../src/core/progress';
import type { Condition, StatBlock } from '../../../src/core/types';

const pack = loadBasePack();
const statsOf = (char: string): StatBlock => ({ ...pack.characters[char].base });

/** A new game with `exp` and `hunts` set. */
const progress = (over: Partial<Pick<Progress, 'exp' | 'hunts'>>): Progress => {
  const p = newProgress(pack);
  return { ...p, ...over, exp: { ...p.exp, ...over.exp } };
};

describe('level, clear and medal conditions', () => {
  it('judge a level by the base exp curve: 60 exp is level 2', () => {
    // Arrange
    const c: Condition = { kind: 'level', char: 'taeho', gte: 2 };

    // Act & Assert
    expect(conditionMet(c, progress({ exp: { taeho: 59 } }), statsOf)).toBe(false);
    expect(conditionMet(c, progress({ exp: { taeho: 60 } }), statsOf)).toBe(true);
    expect(conditionMet({ ...c, char: 'nobody' }, newProgress(pack), statsOf)).toBe(false);
  });

  it('judge wins and medals ever earned from the hunt\'s record, a wrong type as none', () => {
    // Arrange
    const clear: Condition = { kind: 'clear', run: 'ch1_hunt1', gte: 3 };
    const medal: Condition = { kind: 'medal', run: 'ch1_hunt1', gte: 2 };
    const some = progress({ hunts: { ch1_hunt1: { clears: 2, medals: ['safe'] } } });
    const enough = progress({ hunts: { ch1_hunt1: { clears: 3, medals: ['safe', 'rally', 'safe'] } } });
    const broken = progress({ hunts: { ch1_hunt1: { clears: '9', medals: 'safe,rally' } as never } });

    // Act & Assert
    expect([conditionMet(clear, some, statsOf), conditionMet(medal, some, statsOf)]).toEqual([false, false]);
    expect([conditionMet(clear, enough, statsOf), conditionMet(medal, enough, statsOf)]).toEqual([true, true]);
    expect([conditionMet(clear, broken, statsOf), conditionMet(medal, broken, statsOf)]).toEqual([false, false]);
    expect(conditionMet({ ...clear, gte: 0 }, newProgress(pack), statsOf)).toBe(true);
  });

  it('read in plain Korean with their progress, by the run\'s own name', () => {
    // Arrange
    const p = progress({ exp: { taeho: 60 }, hunts: { ch1_hunt1: { clears: 1, medals: ['safe', 'swift'] } } });

    // Act
    const level = describeCondition({ kind: 'level', char: 'taeho', gte: 10 }, pack, p, statsOf);
    const clear = describeCondition({ kind: 'clear', run: 'ch1_hunt1', gte: 3 }, pack, p, statsOf);
    const medal = describeCondition({ kind: 'medal', run: 'ch1_hunt1', gte: 3 }, pack, p, statsOf);

    // Assert
    expect(level).toEqual({ text: '강태호 레벨 10 이상', met: false, progress: { ratio: 0.2, current: '2', target: '10' } });
    expect(clear).toMatchObject({ text: '머슬팩토리 3번 클리어', met: false, progress: { current: '1', target: '3' } });
    expect(medal).toMatchObject({ text: '머슬팩토리 메달 3개', met: false, progress: { current: '2', target: '3' } });
    expect(formatCondition(medal)).toBe('머슬팩토리 메달 3개 (현재 2)');
  });

  it('pass the pack check on a character and a run the pack has', () => {
    // Arrange
    const conds: Condition[] = [
      { kind: 'level', char: 'taeho', gte: 10 },
      { kind: 'clear', run: 'ch1_mujin_rematch', gte: 1 },
      { kind: 'medal', run: 'ch1_hunt1', gte: 3 },
    ];

    // Act
    const errs = conditionChecker(pack)('scenes.x.requires', conds);

    // Assert
    expect(errs).toEqual([]);
  });

  it('are named by the pack check for an unknown character or run, a run that is no text, and a gte that is no number', () => {
    // Arrange
    const conds = [
      { kind: 'level', char: 'nobody', gte: 10 },
      { kind: 'level', char: 'taeho', gte: '10' },
      { kind: 'clear', run: 'nowhere', gte: 1 },
      { kind: 'clear', run: 'constructor', gte: 1 },
      { kind: 'medal', run: 3, gte: 1 },
      { kind: 'medal', run: 'ch1_hunt1' },
    ] as unknown as Condition[];

    // Act
    const errs = conditionChecker(pack)('w', conds);

    // Assert
    expect(errs).toEqual([
      "w: unknown character 'nobody'",
      "w: 'level' gte is not a number",
      "w: unknown run 'nowhere'",
      "w: unknown run 'constructor'",
      "w: unknown run '3'",
      "w: 'medal' gte is not a number",
    ]);
  });
});
