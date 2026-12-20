import { describe, expect, it } from 'vitest';
import { loadBasePack, validatePack } from '../../../src/core/content';
import { newProgress } from '../../../src/core/progress';
import { afterScene, openingDue } from '../../../src/core/story';
import { defaultTuning, tuningFrom } from '../../../src/core/tuning';
import type { SceneDef } from '../../../src/core/types';

const scene = (next?: SceneDef['next']): SceneDef => ({ id: 's', kind: 'story', requires: [], script: 's', onComplete: {}, ...(next ? { next } : {}) });

describe('afterScene', () => {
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
