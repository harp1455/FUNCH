import { describe, expect, it } from 'vitest';
import { loadBasePack, validatePack } from '../../../src/core/content';
import { bondScene } from '../../../src/core/care';
import { completeScene, newProgress, withJoined, type Progress } from '../../../src/core/progress';
import { markStandIns } from '../../../src/core/standIn';
import { afterScene, chainTarget, commissionAfter, finishStory, openingDue, runIntro, startStory } from '../../../src/core/story';
import { effectiveStats } from '../../../src/core/stats';
import { defaultTuning, tuningFrom } from '../../../src/core/tuning';
import type { ContentPack, SceneDef } from '../../../src/core/types';

const scene = (next?: SceneDef['next']): SceneDef => ({ id: 's', kind: 'story', requires: [], script: 's', onComplete: {}, ...(next ? { next } : {}) });

describe('afterScene', () => {
  it('requires the first bond even when a scene chains directly to an attack', () => {
    const pack = loadBasePack(), p = newProgress(pack);
    const next = { scene: 'ch1_ep_gym_attack' };
    expect(chainTarget(pack, p, scene(next), false)).toBeNull();
    expect(chainTarget(pack, { ...p, seenScenes: ['ijun_adult_1'] }, scene(next), false)).toEqual(next);
  });

  it('returns next on a first play', () => {
    expect(afterScene(scene({ scene: 'b' }), false)).toEqual({ scene: 'b' });
    expect(afterScene(scene({ run: 'r' }), false)).toEqual({ run: 'r' });
  });
  it('returns null on a replay, whatever next says', () => {
    expect(afterScene(scene({ scene: 'b' }), true)).toBeNull();
    expect(afterScene(scene({ run: 'r' }), true)).toBeNull();
  });
  it('returns null for a scene without next', () => {
    expect(afterScene(scene(), false)).toBeNull();
  });
});

describe('openingDue', () => {
  const pack = loadBasePack();
  const p = newProgress(pack, defaultTuning);
  it('is due until the opening scene is seen', () => {
    expect(openingDue(p, 'prologue_world')).toBe(true);
    expect(openingDue({ ...p, seenScenes: ['ch1_intro'] }, 'prologue_world')).toBe(true);
    expect(openingDue({ ...p, seenScenes: ['prologue_world'] }, 'prologue_world')).toBe(false);
  });
});

describe('shipped first-run chain', () => {
  const pack = loadBasePack();
  it('the opening scene is configured and chains prologue -> 발령 -> first hunt', () => {
    expect(defaultTuning.openingScene).toBe('prologue_world');
    expect(tuningFrom({ meta: { startChapter: 'ch1', openingScene: 'x' } }).openingScene).toBe('x');
    expect(pack.scenes.prologue_world.next).toEqual({ scene: 'ch1_intro' });
    expect(pack.scenes.ch1_intro.next).toEqual({ run: 'ch1_hunt1' });
  });

  it('plays 「첫 출동」 before the first hunt, 「첫 과열」 after it, and goes on into 태호 1단계', () => {
    // Arrange: a new game that has seen the prologue and 발령 (their chains: ch1_intro, then the hunt's party screen).
    const p0 = newProgress(pack, defaultTuning);
    const prologue = played(pack, p0, 'prologue_world');
    expect(chainTarget(pack, prologue, pack.scenes.prologue_world, false)).toEqual({ scene: 'ch1_intro' });
    const intro = played(pack, prologue, 'ch1_intro');
    expect(chainTarget(pack, intro, pack.scenes.ch1_intro, false)).toEqual({ run: 'ch1_hunt1' });

    // Act / Assert: 출격 plays the bridge once, then the run starts at once.
    expect(runIntro(pack, intro, 'ch1_hunt1')).toBe('ch1_amp');
    const amp = played(pack, intro, 'ch1_amp');
    // played from the chapter list instead (no run), it goes on to the hunt's party screen, where 출격 no longer replays it
    expect(chainTarget(pack, amp, pack.scenes.ch1_amp, false)).toEqual({ run: 'ch1_hunt1' });
    expect(runIntro(pack, amp, 'ch1_hunt1')).toBeNull();
    // the hunt is won: the result screen goes on to the second bridge, which opens 태호 1단계
    const won = { ...amp, questsDone: ['q_ch1_hunt1'] };
    expect(pack.runs.ch1_hunt1.next).toEqual({ scene: 'ch1_firstheat' });
    const heat = played(pack, won, 'ch1_firstheat');
    expect(chainTarget(pack, heat, pack.scenes.ch1_firstheat, false)).toEqual({ scene: 'taeho_adult_1' });
    // 「첫 과열」 brings 태호 to 과열 (onComplete.heat), and his 1단계, seen to its end, releases it
    expect(heat.fatigue.taeho).toBe(defaultTuning.overheatAt);
    expect(played(pack, heat, 'taeho_adult_1').fatigue.taeho).toBe(0);
    // …and 이준, whom 태호 releases off-screen in it, ends at 0 from whatever the hunt left him
    const hunted = { ...won, fatigue: { taeho: 27, ijun: 34 } };
    expect(played(pack, hunted, 'ch1_firstheat').fatigue).toEqual({ taeho: defaultTuning.overheatAt, ijun: 0 });
    // 무진's story and its run come after; his chain into the run is unchanged
    expect(chainTarget(pack, heat, pack.scenes.ch1_mujin, false)).toEqual({ run: 'ch1_mujin' });
  });
});

describe('전담 의뢰 chain (통합 14)', () => {
  const pack = loadBasePack();
  const BONUS = { taeho: { def: 2 }, ijun: { spd: 1 }, mujin: { atk: 4 } } as const;
  const statsOf = (p: Progress) => (char: string) => effectiveStats(char, p, pack);
  /** A game that has seen `char`'s bond scenes 1 and 2, with 무진 joined, and `char` at 히트 50 from the hunt. */
  const bonded = (char: string): Progress => {
    const p = withJoined({ ...newProgress(pack, defaultTuning), flags: ['join_mujin'] }, pack);
    return { ...p, seenScenes: [`${char}_adult_1`, `${char}_adult_2`], fatigue: { ...p.fatigue, [char]: 50 } };
  };

  for (const [char, mods] of Object.entries(BONUS)) {
    const run = `${char}_commission`;
    it(`plays ${run}'s story before its first sortie, the one after on a win, and goes on into ${char}'s 3단계`, () => {
      // Arrange
      const p = bonded(char);

      // Act / Assert: 출격 plays the story before once
      expect(runIntro(pack, p, run)).toBe(`${run}_before`);
      const before = played(pack, p, `${run}_before`);
      expect(runIntro(pack, before, run)).toBeNull();
      // the win goes on to the story after, and its end into the 3단계
      expect(pack.runs[run].next).toEqual({ scene: `${run}_after` });
      const won = { ...before, questsDone: [`q_${run}`] };
      const after = played(pack, won, `${run}_after`);
      expect(chainTarget(pack, after, pack.scenes[`${run}_after`], false)).toEqual({ scene: `${char}_adult_3` });
      // the 3단계 seen to its end releases the 히트 and raises the stat once
      const bond3 = played(pack, after, `${char}_adult_3`);
      expect(bond3.fatigue[char]).toBe(0);
      expect(after.sceneBonuses[char]).toBeUndefined();
      expect(bond3.sceneBonuses[char]).toEqual(mods);
    });

    it(`keeps ${char}'s 3단계 shut to 과열 진정 until the story after ${run} is seen, though the 의뢰 is won`, () => {
      // Arrange: won, the story after not seen (the result screen left before 「이야기 계속」)
      const won = { ...bonded(char), questsDone: [`q_${run}`] };
      const after = completeScene(won, pack.scenes[`${run}_after`]);

      // Act / Assert
      expect(bondScene(pack, won, statsOf(won), char, 0)).toBeNull();
      expect(bondScene(pack, after, statsOf(after), char, 0)?.id).toBe(`${char}_adult_3`);
      // …nor before the 의뢰 is won, the story after seen or not
      const unwon = completeScene(bonded(char), pack.scenes[`${run}_after`]);
      expect(bondScene(pack, unwon, statsOf(unwon), char, 0)).toBeNull();
    });

    it(`offers ${run}'s story after again from its row once won, until it is seen`, () => {
      // Arrange: won, and the result screen left before 「이야기 계속」
      const p = bonded(char), won = { ...p, questsDone: [`q_${run}`] };

      // Act / Assert
      expect(commissionAfter(pack, p, run)).toBeNull();
      expect(commissionAfter(pack, won, run)).toBe(`${run}_after`);
      expect(commissionAfter(pack, completeScene(won, pack.scenes[`${run}_after`]), run)).toBeNull();
    });
  }

  it('offers no story after for a main-path hunt (its story has its own row), a stand-in or an unknown run', () => {
    // Arrange: 머슬팩토리 won, its 「첫 과열」 not yet seen
    const p = { ...newProgress(pack, defaultTuning), questsDone: ['q_ch1_hunt1'] };
    const won = { ...bonded('taeho'), questsDone: ['q_taeho_commission'] };
    const fallback = markStandIns(pack, new Map([['taeho_commission_after', 'unloaded' as const]]));

    // Act / Assert
    expect(pack.runs.ch1_hunt1.next).toEqual({ scene: 'ch1_firstheat' });
    expect(commissionAfter(pack, p, 'ch1_hunt1')).toBeNull();
    expect(commissionAfter(fallback, won, 'taeho_commission')).toBeNull();
    expect(commissionAfter(pack, won, 'no_such_run')).toBeNull();
  });
});

/** `p` once scene `id` of `pack` has played to its end the first time (no choice picked). */
function played(pack: ContentPack, p: Progress, id: string): Progress {
  const def = pack.scenes[id];
  return finishStory(p, startStory(def.script, pack), def);
}

describe('runIntro', () => {
  const pack = loadBasePack();
  const p = newProgress(pack, defaultTuning);

  it('gives the run\'s intro scene while it is unseen', () => {
    expect(runIntro(pack, p, 'ch1_hunt1')).toBe('ch1_amp');
  });

  it('is null once the intro has been seen', () => {
    expect(runIntro(pack, { ...p, seenScenes: ['ch1_amp'] }, 'ch1_hunt1')).toBeNull();
  });

  it('is null while the intro stands in for content this boot does not have', () => {
    // Arrange: a fallback boot whose copy of the script is not the server's
    const fallback = markStandIns(pack, new Map([['ch1_amp', 'unloaded' as const]]));

    // Act / Assert
    expect(runIntro(fallback, p, 'ch1_hunt1')).toBeNull();
  });

  it('is null for an intro the pack does not have, or one that is not a story scene', () => {
    // Arrange
    const ghost = structuredClone(pack);
    ghost.runs.ch1_hunt1.intro = { scene: 'ghost' };
    const adult = structuredClone(pack);
    adult.runs.ch1_hunt1.intro = { scene: 'taeho_adult_1' };

    // Act / Assert
    expect(runIntro(ghost, p, 'ch1_hunt1')).toBeNull();
    expect(runIntro(adult, p, 'ch1_hunt1')).toBeNull();
  });

  it('is null for a run without an intro, and for an unknown run', () => {
    expect(pack.runs.ch1_mujin.intro).toBeUndefined();
    expect(runIntro(pack, p, 'ch1_mujin')).toBeNull();
    expect(runIntro(pack, p, 'nope')).toBeNull();
    expect(runIntro(pack, p, 'constructor')).toBeNull();
  });
});

describe('chainTarget', () => {
  const pack = loadBasePack();
  const p0 = newProgress(pack, defaultTuning);
  const heat = pack.scenes.ch1_firstheat;
  /** Progress right before 「첫 과열」 ends: the first hunt won. */
  const before: Progress = { ...p0, questsDone: ['q_ch1_hunt1'], seenScenes: ['prologue_world', 'ch1_intro', 'ch1_amp'] };

  it('lets a run chain through as before', () => {
    expect(chainTarget(pack, p0, pack.scenes.ch1_intro, false)).toEqual({ run: 'ch1_hunt1' });
    expect(chainTarget(pack, p0, pack.scenes.ch1_mujin, false)).toEqual({ run: 'ch1_mujin' });
  });

  it('judges the target\'s conditions on the progress after the scene was recorded', () => {
    // Arrange: taeho_adult_1 asks for 「첫 과열」 seen, which only its own record gives
    const after = completeScene(before, heat);

    // Act / Assert
    expect(chainTarget(pack, before, heat, false)).toBeNull();
    expect(chainTarget(pack, after, heat, false)).toEqual({ scene: 'taeho_adult_1' });
  });

  it('stops when the target\'s conditions are not met', () => {
    // Arrange: a save with 「첫 과열」 seen but the hunt not won (a pack that moved the quest)
    const after = { ...completeScene(before, heat), questsDone: [] };

    // Act / Assert
    expect(chainTarget(pack, after, heat, false)).toBeNull();
  });

  it('judges a stat condition with the stats of the new progress, the ended scene\'s bonus counted', () => {
    // Arrange: the target asks 태호's attack 17; the ended scene gives him +3 (his base is 14)
    const pk = structuredClone(pack);
    pk.scenes.ch1_firstheat.onComplete = { statBonus: { char: 'taeho', mods: { atk: 3 } } };
    pk.scenes.taeho_adult_1.requires = [{ kind: 'stat', char: 'taeho', stat: 'atk', gte: 17 }];
    const after = completeScene(before, pk.scenes.ch1_firstheat);

    // Act / Assert
    expect(pk.characters.taeho.base.atk).toBe(14);
    expect(chainTarget(pk, before, pk.scenes.ch1_firstheat, false)).toBeNull();
    expect(chainTarget(pk, after, pk.scenes.ch1_firstheat, false)).toEqual({ scene: 'taeho_adult_1' });
  });

  it('never leads into an adult scene already seen', () => {
    // Arrange
    const after = { ...completeScene(before, heat), seenScenes: [...before.seenScenes, 'ch1_firstheat', 'taeho_adult_1'] };

    // Act / Assert
    expect(chainTarget(pack, after, heat, false)).toBeNull();
  });

  it('stops at a target that stands in for content this boot does not have, or that the pack lacks', () => {
    // Arrange: an installed boot whose pack gives no real script for the adult scene
    const after = completeScene(before, heat);
    const missing = markStandIns(pack, new Map([['taeho_adult_1', 'missing' as const]]));
    const ghost = structuredClone(pack);
    ghost.scenes.ch1_firstheat.next = { scene: 'ghost' };

    // Act / Assert
    expect(chainTarget(missing, after, missing.scenes.ch1_firstheat, false)).toBeNull();
    expect(chainTarget(ghost, after, ghost.scenes.ch1_firstheat, false)).toBeNull();
  });

  it('is null on a replay and for a scene without next', () => {
    const after = completeScene(before, heat);
    expect(chainTarget(pack, after, heat, true)).toBeNull();
    expect(chainTarget(pack, after, pack.scenes.ch1_mujin_join, false)).toBeNull();
  });
});

describe('validatePack next refs', () => {
  it('flags a next that names no scene or run', () => {
    const pack = structuredClone(loadBasePack());
    expect(validatePack(pack)).toEqual([]);
    pack.scenes.prologue_world.next = { scene: 'nope' };
    pack.scenes.ch1_intro.next = { run: 'nada' };
    const errs = validatePack(pack);
    expect(errs).toContain("scenes.prologue_world.next: unknown scene 'nope'");
    expect(errs).toContain("scenes.ch1_intro.next: unknown run 'nada'");
  });
});
