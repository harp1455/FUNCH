import { describe, expect, it } from 'vitest';
import { loadBasePack, mergePacks, validatePack } from '../../../src/core/content';
import type { ContentPack } from '../../../src/core/types';

/** Builds a test pack as a modified deep copy of the base pack. */
function packWith(edit: (p: ContentPack) => void): ContentPack {
  const p = structuredClone(loadBasePack());
  edit(p);
  return p;
}

describe('validatePack', () => {
  it('accepts the base pack', () => {
    expect(validatePack(loadBasePack())).toEqual([]);
  });

  it('reports an unknown skill on a character', () => {
    const errs = validatePack(packWith((p) => { p.characters.kai.skills.push('nope'); }));
    expect(errs).toContain("characters.kai.skills: unknown skill 'nope'");
  });

  it('reports an unknown skill in an enemy pattern', () => {
    const errs = validatePack(packWith((p) => { p.enemies[Object.keys(p.enemies)[0]].pattern.push('nope'); }));
    expect(errs.some((e) => e.endsWith("pattern: unknown skill 'nope'"))).toBe(true);
  });

  it('reports an unknown enemy in a run battle', () => {
    const errs = validatePack(packWith((p) => { p.runs.ch1_hunt1.battles[0].push('ghost'); }));
    expect(errs).toContain("runs.ch1_hunt1.battles: unknown enemy 'ghost'");
  });

  it('reports a quest condition no run completes', () => {
    const errs = validatePack(packWith((p) => { p.scenes.kai_adult_1.requires.push({ kind: 'quest', id: 'q_missing' }); }));
    expect(errs).toContain("scenes.kai_adult_1.requires: unknown quest 'q_missing'");
  });

  it('reports a scene whose script is missing', () => {
    const errs = validatePack(packWith((p) => { p.scenes.kai_adult_1.script = 'no_script'; }));
    expect(errs).toContain("scenes.kai_adult_1.script: unknown script 'no_script'");
  });

  it('reports unknown characters in scene fields and conditions', () => {
    const errs = validatePack(packWith((p) => {
      p.scenes.ch1_intro.char = 'ghost';
      p.scenes.kai_adult_1.onComplete.statBonus = { char: 'ghost', mods: { atk: 1 } };
      p.scenes.kai_adult_1.onComplete.affection = { char: 'ghost', delta: 1 };
      p.scenes.kai_adult_2.requires.push({ kind: 'affection', char: 'ghost', gte: 1 });
    }));
    expect(errs).toContain("scenes.ch1_intro.char: unknown character 'ghost'");
    expect(errs).toContain("scenes.kai_adult_1.onComplete.statBonus: unknown character 'ghost'");
    expect(errs).toContain("scenes.kai_adult_1.onComplete.affection: unknown character 'ghost'");
    expect(errs).toContain("scenes.kai_adult_2.requires: unknown character 'ghost'");
  });

  it('reports unknown sceneSeen and unset flag conditions', () => {
    const errs = validatePack(packWith((p) => {
      p.scenes.kai_adult_2.requires.push({ kind: 'sceneSeen', id: 'nowhere' }, { kind: 'flag', id: 'never_set' });
    }));
    expect(errs).toContain("scenes.kai_adult_2.requires: unknown scene 'nowhere'");
    expect(errs).toContain("scenes.kai_adult_2.requires: unknown flag 'never_set'");
  });

  it('accepts a flag set by a scene or by a script choice', () => {
    const errs = validatePack(packWith((p) => {
      p.scenes.ch1_intro.onComplete.setFlags = ['f_scene'];
      p.scripts.ch1_intro.find((l) => l.choice)!.choice![0].set = ['f_choice'];
      p.scenes.kai_adult_2.requires.push({ kind: 'flag', id: 'f_scene' }, { kind: 'flag', id: 'f_choice' });
    }));
    expect(errs).toEqual([]);
  });

  it('reports bad chapter node refs and nextRequires', () => {
    const errs = validatePack(packWith((p) => {
      const nodes = p.chapters.ch1.nodes;
      nodes.push({ id: 'x1', type: 'scene', ref: 'nope_s', requires: [] });
      nodes.push({ id: 'x2', type: 'run', ref: 'nope_r', requires: [] });
      nodes.push({ id: 'x3', type: 'interact', ref: 'nope_c', requires: [] });
      nodes.push({ id: 'x4', type: 'minigame', ref: 'anything', requires: [] });
      p.chapters.ch1.nextRequires.push({ kind: 'quest', id: 'q_missing' });
    }));
    expect(errs).toContain("chapters.ch1.nodes: unknown scene 'nope_s'");
    expect(errs).toContain("chapters.ch1.nodes: unknown run 'nope_r'");
    expect(errs).toContain("chapters.ch1.nodes: unknown character 'nope_c'");
    expect(errs).toContain("chapters.ch1.nextRequires: unknown quest 'q_missing'");
    expect(errs.some((e) => e.includes('anything'))).toBe(false);
  });

  it('reports bad conditions on outfits', () => {
    const errs = validatePack(packWith((p) => {
      p.characters.kai.outfits[1].requires.push({ kind: 'quest', id: 'q_missing' });
    }));
    expect(errs).toContain("characters.kai.outfits: unknown quest 'q_missing'");
  });

  it('reports out-of-range choice goto and unknown choice affection char', () => {
    const errs = validatePack(packWith((p) => {
      const c = p.scripts.ch1_intro.find((l) => l.choice)!.choice!;
      c[0].goto = 999;
      c[1].affection = { char: 'ghost', delta: 1 };
    }));
    expect(errs).toContain('scripts.ch1_intro.choice.goto: out of range 999');
    expect(errs).toContain("scripts.ch1_intro.choice.affection: unknown character 'ghost'");
  });
});

describe('base pack content', () => {
  const base = loadBasePack();

  it('has the required shape', () => {
    expect(Object.keys(base.characters).sort()).toEqual(['doyun', 'haru', 'jin', 'kai', 'ren']);
    expect(Object.keys(base.enemies)).toHaveLength(4);
    expect(Object.keys(base.augments)).toHaveLength(12);
    expect(base.upgrades).toHaveLength(4);
    expect(base.runs.ch1_hunt1.battles).toHaveLength(3);
    expect(base.runs.ch1_hunt1.completesQuest).toBe('q_ch1_hunt1');
    expect(base.scenes.ch1_intro.requires).toEqual([]);
    expect(base.scripts[base.scenes.ch1_intro.script].some((l) => l.end)).toBe(true);
    expect(base.characters.kai.base.atk).toBeLessThan(25);
    expect(base.characters.kai.outfits[1].requires[0].kind).toBe('stat');
  });
});

describe('mergePacks', () => {
  it('lets a later pack override ids, scripts and upgrades, and takes its id/version', () => {
    const base = loadBasePack();
    const adult = packWith((p) => {
      p.id = 'adult';
      p.version = '9.9.9';
      p.characters = {};
      p.skills = {};
      p.enemies = {};
      p.augments = {};
      p.runs = {};
      p.chapters = {};
      p.scenes = { kai_adult_1: { ...base.scenes.kai_adult_1, script: 'kai_adult_1_alt' } };
      p.scripts = { kai_adult_1_alt: [{ text: 'alt', end: true }] };
      p.upgrades = [{ stat: 'hp', perLevel: 99, costBase: 1, costGrowth: 1, maxLevel: 1 }];
    });
    const merged = mergePacks([base, adult]);
    expect(merged.scenes.kai_adult_1.script).toBe('kai_adult_1_alt');
    expect(merged.scripts.kai_adult_1_alt).toBeDefined();
    expect(merged.scripts.ch1_intro).toEqual(base.scripts.ch1_intro);
    expect(merged.characters.kai).toEqual(base.characters.kai);
    expect(merged.upgrades.find((u) => u.stat === 'hp')!.perLevel).toBe(99);
    expect(merged.upgrades.find((u) => u.stat === 'atk')).toEqual(base.upgrades.find((u) => u.stat === 'atk'));
    expect(merged.id).toBe('adult');
    expect(merged.version).toBe('9.9.9');
    expect(validatePack(merged)).toEqual([]);
  });

  it('does not mutate its inputs', () => {
    const base = loadBasePack();
    const snapshot = structuredClone(base);
    mergePacks([base, packWith((p) => { p.characters.kai.name = 'X'; })]);
    expect(base).toEqual(snapshot);
  });
});
