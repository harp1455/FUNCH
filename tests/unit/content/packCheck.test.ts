// Vitest: the condition checks validatePack and the season events share (src/core/packCheck.ts).
import { describe, expect, it } from 'vitest';
import { validatePack } from '../../../src/core/content';
import { FIXED_MAX, conditionChecker, fixedAndEpisodeProblems } from '../../../src/core/packCheck';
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

describe('fixedAndEpisodeProblems (통합 8)', () => {
  /** The fixture pack with one valid episode, a stage on its hunt and a fixed member on its chapter. */
  const valid = () => {
    const pack = loadTestPack();
    pack.runs.ch1_hunt1.stage = 'gym';
    pack.chapters.ch1.fixed = ['kai'];
    pack.scenes.ep_gym = { id: 'ep_gym', kind: 'episode', char: 'kai', requires: [], script: 'ep_gym', onComplete: {}, episode: { type: 'attack', place: 'gym', runs: ['ch1_hunt1'] } };
    pack.scripts.ep_gym = [{ text: '습격', end: true }];
    return pack;
  };

  it('accepts fixed members, an episode and its place', () => {
    expect(fixedAndEpisodeProblems(valid())).toEqual([]);
    expect(validatePack(valid())).toEqual([]);
  });

  it('names a fixed list with an unknown character, one twice, too many, or that is not a list', () => {
    // Arrange
    const pack = valid();
    pack.chapters.ch1.fixed = ['kai', 'kai', 'nobody', 'ren'];
    pack.runs.ch1_hunt1.fixed = 'kai' as unknown as string[];

    // Act
    const errs = fixedAndEpisodeProblems(pack);

    // Assert
    expect(errs).toEqual([
      `chapters.ch1.fixed: 4 characters, at most ${FIXED_MAX}`,
      "chapters.ch1.fixed: unknown character 'nobody'",
      'chapters.ch1.fixed: a character twice',
      'runs.ch1_hunt1.fixed: not a list of characters',
    ]);
  });

  it('names an episode of an unknown type or run, a bad place, an attack on no one, and a stat bonus', () => {
    // Arrange
    const pack = valid();
    pack.scenes.ep_gym = {
      ...pack.scenes.ep_gym, char: undefined, onComplete: { statBonus: { char: 'kai', mods: { atk: 1 } } },
      episode: { type: 'attack', runs: ['no_run'], place: '' },
    };
    pack.scenes.ep_odd = { ...pack.scenes.ep_gym, id: 'ep_odd', char: 'kai', onComplete: {}, episode: { type: 'party' as 'story' } };

    // Act
    const errs = fixedAndEpisodeProblems(pack);

    // Assert
    expect(errs).toEqual([
      'scenes.ep_gym.onComplete.statBonus: an episode raises no stat',
      "scenes.ep_gym.episode.runs: unknown run 'no_run'",
      'scenes.ep_gym.episode.place: not a place name',
      'scenes.ep_gym.char: an attack names the companion it falls on',
      "scenes.ep_odd.episode.type: unknown episode type 'party'",
    ]);
  });

  it('names an episode cast that is not a list, names an unknown character, or one twice', () => {
    // Arrange
    const pack = valid();
    pack.scenes.ep_gym = { ...pack.scenes.ep_gym, episode: { type: 'place', place: 'gym', cast: ['kai', 'nobody', 'kai'] } };
    pack.scenes.ep_two = { ...pack.scenes.ep_gym, id: 'ep_two', episode: { type: 'place', place: 'gym', cast: 'kai' as unknown as string[] } };

    // Act
    const errs = fixedAndEpisodeProblems(pack);

    // Assert
    expect(errs).toEqual([
      "scenes.ep_gym.episode.cast: unknown character 'nobody'",
      'scenes.ep_gym.episode.cast: a character twice',
      'scenes.ep_two.episode.cast: not a list of characters',
    ]);
  });

  it('names an episode a chapter lists as a node, and an `episode` on a scene that is not one', () => {
    // Arrange
    const pack = valid();
    pack.chapters.ch1.nodes.push({ id: 'n9', type: 'scene', ref: 'ep_gym', requires: [] });
    pack.scenes.ch1_intro = { ...pack.scenes.ch1_intro, episode: { type: 'story' } };

    // Act
    const errs = fixedAndEpisodeProblems(pack);

    // Assert
    expect(errs).toEqual([
      "chapters.ch1.nodes: scene 'ep_gym' is an episode",
      'scenes.ch1_intro.episode: only an episode scene has one',
    ]);
  });

  it('names a positive heat on the companion a 결속 장면 or an attack releases; other heat passes', () => {
    // Arrange
    const pack = valid();
    pack.scenes.ep_gym.onComplete = { heat: { char: 'kai', delta: 30 } };
    pack.scenes.kai_adult_1.onComplete = { ...pack.scenes.kai_adult_1.onComplete, heat: { char: 'kai', delta: 5 } };
    pack.scenes.kai_adult_2.onComplete = { ...pack.scenes.kai_adult_2.onComplete, heat: { char: 'kai', delta: -5 } };
    pack.scenes.ep_place = { ...pack.scenes.ep_gym, id: 'ep_place', onComplete: { heat: { char: 'kai', delta: 30 } }, episode: { type: 'place', place: 'gym' } };
    pack.scenes.ch1_intro.onComplete = { heat: { char: 'kai', delta: 100 } };

    // Act
    const errs = fixedAndEpisodeProblems(pack);

    // Assert
    expect(errs).toEqual([
      "scenes.kai_adult_1.onComplete.heat: its first view releases 'kai', so it adds him no 히트",
      "scenes.ep_gym.onComplete.heat: its first view releases 'kai', so it adds him no 히트",
    ]);
  });

  it('checks every change of a heat list: a positive one on the companion it releases is named by its index', () => {
    // Arrange: an attack whose second change raises its own companion; a 결속 장면 that lowers him and raises another.
    const pack = valid();
    pack.scenes.ep_gym.onComplete = { heat: [{ char: 'ren', delta: 30 }, { char: 'kai', delta: 10 }] };
    pack.scenes.kai_adult_1.onComplete = { ...pack.scenes.kai_adult_1.onComplete, heat: [{ char: 'kai', delta: -100 }, { char: 'ren', delta: 40 }] };
    pack.scenes.ch1_intro.onComplete = { heat: [{ char: 'kai', delta: 100 }, { char: 'ren', delta: -100 }] };

    // Act
    const errs = fixedAndEpisodeProblems(pack);

    // Assert
    expect(errs).toEqual(["scenes.ep_gym.onComplete.heat[1]: its first view releases 'kai', so it adds him no 히트"]);
  });

  it('reaches validatePack, which refuses such a pack', () => {
    const pack = valid();
    pack.chapters.ch1.fixed = ['nobody'];
    expect(validatePack(pack)).toContain("chapters.ch1.fixed: unknown character 'nobody'");
  });
});
