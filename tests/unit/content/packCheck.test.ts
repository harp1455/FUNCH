// Vitest: the condition checks validatePack and the season events share (src/core/packCheck.ts).
import { describe, expect, it } from 'vitest';
import { validatePack } from '../../../src/core/content';
import { conditionChecker } from '../../../src/core/packCheck';
import type { Condition } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';

describe('conditionChecker', () => {
  it('accepts conditions on the quests, flags, scenes, characters and stats the pack has', () => {
    // Arrange
    const pack = loadTestPack();
    const flag = Object.values(pack.scenes).flatMap((s) => s.onComplete.setFlags ?? [])[0];
    const conds: Condition[] = [
      { kind: 'quest', id: 'q_ch1_hunt1' },
      { kind: 'sceneSeen', id: 'ch1_intro' },
      { kind: 'affection', char: 'kai', gte: 10 },
      { kind: 'stat', char: 'kai', stat: 'atk', gte: 20 },
      ...(flag ? [{ kind: 'flag', id: flag } as Condition] : []),
    ];

    // Act
    const errs = conditionChecker(pack)('events.winter.nodes.n1', conds);

    // Assert
    expect(errs).toEqual([]);
  });

  it('names each unknown quest, flag, scene, character, stat and kind under its place', () => {
    // Arrange
    const conds = [
      { kind: 'quest', id: 'q_none' },
      { kind: 'flag', id: 'f_none' },
      { kind: 'sceneSeen', id: 's_none' },
      { kind: 'affection', char: 'ghost', gte: 'ten' },
      { kind: 'stat', char: 'kai', stat: 'luck', gte: 1 },
      { kind: 'moon' },
    ] as unknown as Condition[];

    // Act
    const errs = conditionChecker(loadTestPack())('here', conds);

    // Assert
    expect(errs).toEqual([
      "here: unknown quest 'q_none'",
      "here: unknown flag 'f_none'",
      "here: unknown scene 's_none'",
      "here: unknown character 'ghost'",
      "here: 'affection' gte is not a number",
      "here: unknown stat 'luck'",
      "here: unknown condition 'moon'",
    ]);
  });

  it('judges a condition the way validatePack does', () => {
    // Arrange
    const pack = loadTestPack();
    const bad: Condition = { kind: 'flag', id: 'f_none' };
    pack.characters.kai.joins = [bad];

    // Act
    const fromPack = validatePack(pack).filter((e) => e.startsWith('characters.kai.joins'));

    // Assert
    expect(fromPack).toEqual(conditionChecker(pack)('characters.kai.joins', [bad]));
  });
});
