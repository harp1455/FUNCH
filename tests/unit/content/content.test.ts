import { describe, expect, it } from 'vitest';
import { PACK_LIMITS, loadBasePack, mergePacks, validatePack } from '../../../src/core/content';
import { loadTestPack } from '../fixtures/pack';
import type { ContentPack } from '../../../src/core/types';

/** Builds a test pack as a modified deep copy of the base pack. */
function packWith(edit: (p: ContentPack) => void): ContentPack {
  const p = structuredClone(loadTestPack());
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

describe('validatePack: what the battle engine and the screens can run', () => {
  it('reports skills aimed at a target their kind cannot use (damage: enemy/allEnemies; heal, guard: ally/self)', () => {
    const errs = validatePack(packWith((p) => {
      p.skills.kai_strike.target = 'ally';
      p.skills.e_bite.target = 'self';
      p.skills.ren_heal.target = 'enemy';
      p.skills.kai_guard.target = 'allEnemies';
    }));
    expect(errs).toContain("skills.kai_strike.target: a damage skill cannot target 'ally'");
    expect(errs).toContain("skills.e_bite.target: a damage skill cannot target 'self'");
    expect(errs).toContain("skills.ren_heal.target: a heal skill cannot target 'enemy'");
    expect(errs).toContain("skills.kai_guard.target: a guard skill cannot target 'allEnemies'");
  });

  it('accepts every target each kind can use', () => {
    const errs = validatePack(packWith((p) => {
      p.skills.kai_strike.target = 'allEnemies';
      p.skills.ren_heal.target = 'self';
      p.skills.kai_guard.target = 'ally';
    }));
    expect(errs).toEqual([]);
  });

  it('reports an ultimate that names no skill, or one also in the character normal skills', () => {
    const errs = validatePack(packWith((p) => {
      p.characters.kai.ultimate = 'nope';
      p.characters.ren.ultimate = p.characters.ren.skills[0];
    }));
    expect(errs).toContain("characters.kai.ultimate: unknown skill 'nope'");
    expect(errs).toContain(`characters.ren.ultimate: '${loadTestPack().characters.ren.skills[0]}' is also in skills`);
  });

  it('holds an ultimate to the same target rules as any skill of its kind', () => {
    const errs = validatePack(packWith((p) => {
      p.skills.t_ult = { id: 't_ult', name: '[시험 필살]', target: 'ally', power: 3, kind: 'damage', cooldown: 0 };
      p.characters.kai.ultimate = 't_ult';
    }));
    expect(errs).toContain("skills.t_ult.target: a damage skill cannot target 'ally'");
  });

  it('accepts a character without an ultimate (an older or hand-written pack, R5)', () => {
    expect(validatePack(packWith((p) => { delete p.characters.kai.ultimate; }))).toEqual([]);
  });

  it('reports an enemy with an empty pattern', () => {
    const errs = validatePack(packWith((p) => { p.enemies.slime.pattern = []; }));
    expect(errs).toContain('enemies.slime.pattern: empty');
  });

  it('reports a run with no battle and a battle with no enemy', () => {
    const errs = validatePack(packWith((p) => {
      p.runs.empty_run = { ...p.runs.ch1_hunt1, id: 'empty_run', battles: [], completesQuest: undefined };
      p.runs.ch1_hunt1.battles[1] = [];
    }));
    expect(errs).toContain('runs.empty_run.battles: empty');
    expect(errs).toContain('runs.ch1_hunt1.battles: battle 1 has no enemy');
  });

  it('reports augmentChoices outside 0..PACK_LIMITS.augmentChoices (0 skips the pick)', () => {
    const at = (n: number) => validatePack(packWith((p) => { p.runs.ch1_hunt1.augmentChoices = n; }));
    expect(at(PACK_LIMITS.augmentChoices + 1)).toContain(`runs.ch1_hunt1.augmentChoices: out of range ${PACK_LIMITS.augmentChoices + 1}`);
    expect(at(-1)).toContain('runs.ch1_hunt1.augmentChoices: out of range -1');
    expect(at(1.5)).toContain('runs.ch1_hunt1.augmentChoices: out of range 1.5');
    expect(at(0)).toEqual([]);
    expect(at(PACK_LIMITS.augmentChoices)).toEqual([]);
  });

  it('reports a choice line with more choices than the story screen lays out', () => {
    const errs = validatePack(packWith((p) => {
      const c = p.scripts.ch1_intro.find((l) => l.choice)!.choice!;
      while (c.length <= PACK_LIMITS.choices) c.push({ ...c[0] });
    }));
    expect(errs).toContain(`scripts.ch1_intro.choice: ${PACK_LIMITS.choices + 1} choices, at most ${PACK_LIMITS.choices}`);
  });

  it('reports an augment with more stat mods than its card has rows', () => {
    const id = Object.keys(loadTestPack().augments)[0];
    const errs = validatePack(packWith((p) => { p.augments[id].mods = { hp: 1, atk: 1, def: 1, spd: 1 }; }));
    expect(errs).toContain(`augments.${id}.mods: 4 stats, at most ${PACK_LIMITS.augmentStats}`);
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

  it('gives every character a damage ultimate of its own with a placeholder name (spec battle-ultimate R5, R6)', () => {
    for (const ch of Object.values(base.characters)) {
      const ult = base.skills[ch.ultimate ?? ''];
      expect(ult, ch.id).toBeDefined();
      expect(ch.skills, ch.id).not.toContain(ch.ultimate);
      expect(ult.kind, ch.id).toBe('damage');
      expect(ult.name, ch.id).toBe(`${ch.name} 필살기 (임시)`);
    }
    expect(new Set(Object.values(base.characters).map((c) => c.ultimate)).size).toBe(Object.keys(base.characters).length);
  });
});

describe('mergePacks', () => {
  it('lets a later pack override ids, scripts and upgrades, and takes its id/version', () => {
    const base = loadTestPack();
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
    const base = loadTestPack();
    const snapshot = structuredClone(base);
    mergePacks([base, packWith((p) => { p.characters.kai.name = 'X'; })]);
    expect(base).toEqual(snapshot);
  });
});
