import { describe, expect, it } from 'vitest';
import { PACK_LIMITS, castOf, loadBasePack, mergePacks, validatePack } from '../../../src/core/content';
import { inChapter, runTitle, sceneTitle } from '../../../src/core/labels';
import { loadTestPack } from '../fixtures/pack';
import { sceneHeat } from '../../../src/core/story';
import { defaultTuning } from '../../../src/core/tuning';
import type { Condition, ContentPack } from '../../../src/core/types';

/** Builds a test pack as a modified deep copy of the fixture pack. */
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

  it('reports a join condition that names an unknown flag, and a malformed aka', () => {
    const errs = validatePack(packWith((p) => {
      p.characters.doyun.joins = [{ kind: 'flag', id: 'join_typo' }];
      p.characters.ren.aka = [1 as unknown as string];
    }));
    expect(errs).toContain("characters.doyun.joins: unknown flag 'join_typo'");
    expect(errs).toContain('characters.ren.aka: not a list of strings');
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

// Review 2026-12-22 (Opus 5.6): the battle adds and multiplies these numbers. A pack with hp "100"
// passed, and its fighter stood with "1000" hp (text joined, not added); a missing stat was NaN,
// a fight lost before the first turn.
describe('validatePack: numbers the battle counts with', () => {
  const raw = (o: unknown) => o as Record<string, unknown>;

  it('reports a base stat that is text, missing or below zero, on characters and enemies', () => {
    const errs = validatePack(packWith((p) => {
      const enemy = Object.values(p.enemies)[0];
      raw(p.characters.kai.base).hp = '100';
      delete raw(p.characters.ren.base).spd;
      raw(enemy.base).hp = 0;
      raw(enemy.base).atk = -1;
    }));
    const enemy = Object.keys(loadTestPack().enemies)[0];
    expect(errs).toEqual(expect.arrayContaining([
      'characters.kai.base.hp: not a number above 0', 'characters.ren.base.spd: not a number 0 or more',
      `enemies.${enemy}.base.hp: not a number above 0`, `enemies.${enemy}.base.atk: not a number 0 or more`,
    ]));
    expect(errs).toHaveLength(4);
  });

  it('reports a skill whose power or cooldown the engine cannot count with', () => {
    const errs = validatePack(packWith((p) => {
      const [a, b] = Object.values(p.skills);
      raw(a).power = '1.5';
      raw(b).cooldown = 1.5;
    }));
    const [a, b] = Object.keys(loadTestPack().skills);
    expect(errs).toEqual([`skills.${a}.power: not a number 0 or more`, `skills.${b}.cooldown: not a whole number 0 or more`]);
  });

  it('reports augment mods that are no stat numbers, tags that are no text and an unknown rarity', () => {
    const errs = validatePack(packWith((p) => {
      const [a, b, c] = Object.values(p.augments);
      raw(a).mods = { attack: 3, hp: '5' };
      raw(b).tags = 'body';
      raw(c).rarity = 'legend';
    }));
    const [a, b, c] = Object.keys(loadTestPack().augments);
    expect(errs).toEqual([
      `augments.${a}.mods: unknown stat 'attack'`, `augments.${a}.mods: 'hp' is not a number`,
      `augments.${b}.tags: not a list of strings`, `augments.${c}.rarity: unknown rarity 'legend'`,
    ]);
  });

  it('reports a condition nobody could meet: an unknown kind or stat, a gte that is text', () => {
    const errs = validatePack(packWith((p) => {
      const add = (c: unknown) => p.scenes.kai_adult_2.requires.push(c as Condition);
      add({ kind: 'quests', id: 'q' });
      add({ kind: 'stat', char: 'kai', stat: 'attack', gte: 3 });
      add({ kind: 'affection', char: 'kai', gte: '10' });
    }));
    expect(errs).toEqual([
      "scenes.kai_adult_2.requires: unknown condition 'quests'", "scenes.kai_adult_2.requires: unknown stat 'attack'",
      "scenes.kai_adult_2.requires: 'affection' gte is not a number",
    ]);
  });

  it('reports a chapter node of an unknown type', () => {
    const errs = validatePack(packWith((p) => { raw(p.chapters.ch1.nodes[0]).type = 'boss'; }));
    expect(errs).toEqual(["chapters.ch1.nodes: unknown node type 'boss'"]);
  });
});

// P-01: a pack that passed validatePack could still trap the story in a loop or hold a line with
// no text, so the first scene never finished (or threw while drawing its first line).
describe('validatePack: scripts the story screen can play to the end', () => {
  const withScript = (lines: unknown) => packWith((p) => { (p.scripts as Record<string, unknown>).ch1_intro = lines; });

  it('reports a script with no lines', () => {
    expect(validatePack(withScript([]))).toContain('scripts.ch1_intro: no lines');
  });

  it('reports a line that loops on itself with no way out', () => {
    expect(validatePack(withScript([{ text: '반복', goto: 0 }]))).toContain('scripts.ch1_intro: line 0 never reaches an end');
  });

  it('reports a choice whose every option leads back into a closed loop', () => {
    const errs = validatePack(withScript([
      { text: '처음' },
      { text: '선택', choice: [{ text: '가', goto: 2 }, { text: '나', goto: 2 }] },
      { text: '돌아가', goto: 1 },
      { text: '끝' },
    ]));
    // Line 0 already leads only into the loop, so it is the first line that cannot end.
    expect(errs).toEqual(['scripts.ch1_intro: line 0 never reaches an end']);
  });

  it('accepts a loop that has a way out, and branches that share a later line', () => {
    expect(validatePack(withScript([
      { text: '질문', choice: [{ text: '다시', goto: 0 }, { text: '그만', goto: 1 }] },
      { text: '가', goto: 3 },
      { text: '나' },
      { text: '합류' },
    ]))).toEqual([]);
  });

  it('accepts null for a background or a CG, which the stage draws as none', () => {
    expect(validatePack(withScript([{ text: '가', bg: null, cg: null }]))).toEqual([]);
  });

  it('accepts a line marked end inside a loop, and ignores lines no path reaches', () => {
    expect(validatePack(withScript([{ text: '끝', end: true }, { text: '못 옴', goto: 1 }]))).toEqual([]);
  });

  it.each([
    ['text: line 0 is not text', [{ text: null }]],
    ['text: line 1 is not text', [{ text: '가' }, { speaker: '태호' }]],
    ['speaker: line 0 is not text', [{ speaker: 3, text: '가' }]],
    ['direction: line 0 is not text', [{ direction: {}, text: '가' }]],
    ['end: line 0 is not true or false', [{ text: '가', end: 'yes' }]],
    ['choice: line 0 is not a list', [{ text: '가', choice: { text: '나', goto: 0 } }]],
    ['choice.text: line 0 is not text', [{ text: '가', choice: [{ goto: 1 }] }, { text: '나' }]],
    ['choice.set: line 0 is not a list of flags', [{ text: '가', choice: [{ text: '나', goto: 1, set: 'f' }] }, { text: '다' }]],
    ['portrait: line 0 is not a list of placed characters', [{ text: '가', portrait: [{ char: 'kai', pos: 'top' }] }]],
    // review P-05: a pack written as JSON by hand; the stage walks `exit` as a list
    ['exit: line 0 is not a list of characters (or * for everyone)', [{ text: '가', exit: 1 }]],
    ['exit: line 0 is not a list of characters (or * for everyone)', [{ text: '가', exit: 'kai' }]],
    ['exit: line 0 is not a list of characters (or * for everyone)', [{ text: '가', exit: { kai: true } }]],
    ['exit: line 0 is not a list of characters (or * for everyone)', [{ text: '가', exit: [1] }]],
    ['exit: line 0 is not a list of characters (or * for everyone)', [{ text: '가', exit: ['nobody'] }]],
    ['line: line 0 is not an object', [null]],
  ])('reports %s', (msg, lines) => {
    expect(validatePack(withScript(lines))).toContain(`scripts.ch1_intro.${msg}`);
  });

  it('accepts an exit list of characters and *', () => {
    expect(validatePack(withScript([{ text: '가', exit: ['kai', '*'] }]))).toEqual([]);
  });
});

// Review I-1: a pack number that is not a number reaches the save (affection "001", a bonus
// "02"), and the next launch cannot read that save and starts over. validatePack stops the pack.
describe('validatePack: numbers that reach the save', () => {
  const choiceAff = (affection: unknown) => packWith((p) => {
    (p.scripts as Record<string, unknown>).ch1_intro = [
      { text: '가', choice: [{ text: '나', goto: 1, affection }] },
      { text: '다' },
    ];
  });

  it.each([['"1"', '1'], ['Infinity', Infinity], ['no delta', undefined]])('reports a choice affection delta of %s', (_, delta) => {
    expect(validatePack(choiceAff({ char: 'kai', delta }))).toContain(
      'scripts.ch1_intro.choice.affection: line 0 is not a character and a number',
    );
  });

  it('accepts a whole or negative choice affection delta, and still names an unknown character', () => {
    expect(validatePack(choiceAff({ char: 'kai', delta: -2 }))).toEqual([]);
    expect(validatePack(choiceAff({ char: 'nobody', delta: 1 }))).toEqual([
      "scripts.ch1_intro.choice.affection: unknown character 'nobody'",
    ]);
  });

  it('reports a scene heat (onComplete.heat) on an unknown character, or a delta that is not a whole number', () => {
    const errs = validatePack(packWith((p) => {
      p.scenes.ch1_intro.onComplete.heat = { char: 'ghost', delta: 10 };
      p.scenes.kai_adult_1.onComplete.heat = { char: 'kai', delta: '1' as unknown as number };
      p.scenes.kai_adult_2.onComplete.heat = { char: 'kai', delta: 1.5 };
    }));
    expect(errs).toContain("scenes.ch1_intro.onComplete.heat: unknown character 'ghost'");
    expect(errs).toContain('scenes.kai_adult_1.onComplete.heat.delta: not a whole number');
    expect(errs).toContain('scenes.kai_adult_2.onComplete.heat.delta: not a whole number');
  });

  it('accepts a whole heat on a story scene, and a negative one on a 결속 장면', () => {
    expect(validatePack(packWith((p) => {
      p.scenes.ch1_intro.onComplete.heat = { char: 'kai', delta: 100 };
      p.scenes.kai_adult_1.onComplete.heat = { char: 'ren', delta: -20 };
    }))).toEqual([]);
  });

  it('accepts onComplete.heat as a list of changes, and an empty one', () => {
    expect(validatePack(packWith((p) => {
      p.scenes.ch1_intro.onComplete.heat = [{ char: 'kai', delta: 100 }, { char: 'ren', delta: -100 }];
      p.scenes.kai_adult_1.onComplete.heat = [];
    }))).toEqual([]);
  });

  it('checks every change of a heat list, each under its own index', () => {
    // Arrange: a good first change, then an unknown character, a delta that is not whole, and no object.
    const errs = validatePack(packWith((p) => {
      p.scenes.ch1_intro.onComplete.heat = [
        { char: 'kai', delta: 100 },
        { char: 'ghost', delta: -100 },
        { char: 'ren', delta: 2.5 },
        5 as unknown as { char: string; delta: number },
      ];
    }));

    // Assert
    expect(errs).toEqual([
      "scenes.ch1_intro.onComplete.heat[1]: unknown character 'ghost'",
      'scenes.ch1_intro.onComplete.heat[2].delta: not a whole number',
      'scenes.ch1_intro.onComplete.heat[3]: not a character and a whole number',
    ]);
  });

  it('reports a heat or affection char that is only a key on Object.prototype, which would break the save', () => {
    // Arrange: 'toString' is `in` every object; finishStory would write fatigue { toString: NaN },
    // which JSON saves as null and the next launch cannot read (save.ts isRecordOf).
    const errs = validatePack(packWith((p) => {
      p.scenes.ch1_intro.onComplete.heat = { char: 'toString', delta: 50 };
      p.scenes.kai_adult_1.onComplete.heat = [{ char: 'kai', delta: 5 }, { char: '__proto__', delta: 5 }];
      p.scenes.kai_adult_2.onComplete.affection = { char: 'constructor', delta: 1 };
    }));

    // Assert
    expect(errs).toContain("scenes.ch1_intro.onComplete.heat: unknown character 'toString'");
    expect(errs).toContain("scenes.kai_adult_1.onComplete.heat[1]: unknown character '__proto__'");
    expect(errs).toContain("scenes.kai_adult_2.onComplete.affection: unknown character 'constructor'");
  });

  it('reports a heat char that is not text, even when its text form names a character', () => {
    // Arrange: a list ['kai'] turns into 'kai' through String(), but the save key would not be checked text.
    const errs = validatePack(packWith((p) => {
      p.scenes.ch1_intro.onComplete.heat = { char: ['kai'] as unknown as string, delta: 10 };
    }));

    // Assert
    expect(errs).toContain('scenes.ch1_intro.onComplete.heat: not a character and a whole number');
  });

  it('reports a scene affection delta that is not a number', () => {
    const errs = validatePack(packWith((p) => {
      p.scenes.kai_adult_1.onComplete.affection = { char: 'kai', delta: '1' as unknown as number };
    }));
    expect(errs).toContain('scenes.kai_adult_1.onComplete.affection.delta: not a number');
  });

  it('reports scene stat bonuses that are not numbers or name no stat', () => {
    const errs = validatePack(packWith((p) => {
      p.scenes.kai_adult_1.onComplete.statBonus!.mods = { atk: '2' as unknown as number };
      p.scenes.kai_adult_2.onComplete.statBonus!.mods = { power: 2 } as never;
      p.scenes.ch1_intro.onComplete.statBonus = { char: 'kai', mods: null as never };
    }));
    expect(errs).toContain("scenes.kai_adult_1.onComplete.statBonus.mods: 'atk' is not a number");
    expect(errs).toContain("scenes.kai_adult_2.onComplete.statBonus.mods: unknown stat 'power'");
    expect(errs).toContain('scenes.ch1_intro.onComplete.statBonus.mods: not a set of stat numbers');
  });

  it('reports run rewards that are not numbers 0 or more', () => {
    const errs = validatePack(packWith((p) => {
      p.runs.ch1_hunt1.rewards = { exp: '50' as unknown as number, currency: -1 };
    }));
    expect(errs).toContain('runs.ch1_hunt1.rewards.exp: not a number 0 or more');
    expect(errs).toContain('runs.ch1_hunt1.rewards.currency: not a number 0 or more');
  });

  it('reports an upgrade whose numbers would turn the currency into NaN', () => {
    const errs = validatePack(packWith((p) => {
      p.upgrades[0] = { ...p.upgrades[0], costBase: '50' as unknown as number, costGrowth: Number.NaN };
      p.upgrades[1] = { ...p.upgrades[1], perLevel: undefined as unknown as number, maxLevel: 2.5 };
      p.upgrades[2] = { ...p.upgrades[2], stat: 'power' as never };
    }));
    const [a, b] = [loadTestPack().upgrades[0].stat, loadTestPack().upgrades[1].stat];
    expect(errs).toContain(`upgrades.${a}.costBase: not a number 0 or more`);
    expect(errs).toContain(`upgrades.${a}.costGrowth: not a number 0 or more`);
    expect(errs).toContain(`upgrades.${b}.perLevel: not a number`);
    expect(errs).toContain(`upgrades.${b}.maxLevel: not a whole number 0 or more`);
    expect(errs).toContain("upgrades.power.stat: unknown stat 'power'");
  });
});

// Review P-04: a flag, a quest or an id that is not text goes into the save as it is (flags [1]),
// and the next launch cannot read that save (save.ts isProgress) and starts over. Every value the
// save keeps as text is checked here, so such a pack never becomes the installed one.
describe('validatePack: flags, quests and ids that reach the save (P-04)', () => {
  it('reports scene flags that are not text', () => {
    const errs = validatePack(packWith((p) => {
      p.scenes.ch1_intro.onComplete.setFlags = [1 as unknown as string];
      p.scenes.kai_adult_1.onComplete.setFlags = 'join_x' as unknown as string[];
    }));
    expect(errs).toContain('scenes.ch1_intro.onComplete.setFlags: not a list of flags');
    expect(errs).toContain('scenes.kai_adult_1.onComplete.setFlags: not a list of flags');
  });

  it('reports a quest a run completes that is not text', () => {
    const errs = validatePack(packWith((p) => { p.runs.ch1_hunt1.completesQuest = 7 as unknown as string; }));
    expect(errs).toContain('runs.ch1_hunt1.completesQuest: not text');
  });

  it('reports a record whose id is not its key (the id goes into the save: seen scenes, roster)', () => {
    const errs = validatePack(packWith((p) => {
      p.scenes.ch1_intro.id = 5 as unknown as string;
      p.characters.kai.id = 'kai2';
      p.runs.ch1_hunt1.id = undefined as unknown as string;
    }));
    expect(errs).toContain("scenes.ch1_intro.id: not 'ch1_intro'");
    expect(errs).toContain("characters.kai.id: not 'kai'");
    expect(errs).toContain("runs.ch1_hunt1.id: not 'ch1_hunt1'");
  });

  it('reports an outfit id that is not text', () => {
    const errs = validatePack(packWith((p) => { p.characters.kai.outfits[1].id = 3 as unknown as string; }));
    expect(errs).toContain('characters.kai.outfits: an outfit id is not text');
  });
});

describe('validatePack: 전담 의뢰 (통합 14)', () => {
  const withCommission = (who: unknown, fixed?: string[]) => packWith((p) => {
    (p.runs.ch1_hunt1 as { commission?: unknown }).commission = who;
    if (fixed) p.runs.ch1_hunt1.fixed = fixed;
  });

  it('accepts a commission of a known companion who is fixed on it', () => {
    expect(validatePack(withCommission('kai', ['kai']))).toEqual([]);
    expect(validatePack(withCommission('kai', ['ren', 'kai']))).toEqual([]);
  });

  it('reports a commission of no known companion, and one whose companion does not have to sortie', () => {
    expect(validatePack(withCommission('ghost', ['kai']))).toContain("runs.ch1_hunt1.commission: unknown character 'ghost'");
    expect(validatePack(withCommission(7, ['kai']))).toContain('runs.ch1_hunt1.commission: not a character id');
    expect(validatePack(withCommission('kai'))).toContain("runs.ch1_hunt1.commission: 'kai' is not in its fixed");
    expect(validatePack(withCommission('kai', ['ren']))).toContain("runs.ch1_hunt1.commission: 'kai' is not in its fixed");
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
    expect(errs).toContain(`augments.${id}: 4 effects (mods and perks), at most ${PACK_LIMITS.augmentStats}`);
  });

  it('counts an augment\'s perks with its mods: the card shows them in the same rows', () => {
    const id = Object.keys(loadTestPack().augments)[0];
    const errs = (perks: object) => validatePack(packWith((p) => { Object.assign(p.augments[id], { mods: { hp: 1, atk: 1 }, perks }); }));
    expect(errs({ grit: 0.1 })).toEqual([]);
    expect(errs({ grit: 0.1, rest: 0.1 })).toContain(`augments.${id}: 4 effects (mods and perks), at most ${PACK_LIMITS.augmentStats}`);
  });

  it('reports a battle with more enemies than stand side by side', () => {
    const at = (n: number) => validatePack(packWith((p) => { p.runs.ch1_hunt1.battles[0] = Array(n).fill(p.runs.ch1_hunt1.battles[0][0]); }));
    expect(at(PACK_LIMITS.enemies)).toEqual([]);
    expect(at(PACK_LIMITS.enemies + 1)).toContain(`runs.ch1_hunt1.battles: battle 0 has ${PACK_LIMITS.enemies + 1} enemies, at most ${PACK_LIMITS.enemies}`);
  });
});

describe('validatePack: traits the party screen can print', () => {
  const base = loadBasePack();
  const errs = (traits: unknown): string[] => {
    const p = structuredClone(base);
    (p.characters.taeho as { traits: unknown }).traits = traits;
    return validatePack(p);
  };
  const trait = { id: 'x', name: '이름', text: '설명', perks: { grit: 0.1 } };

  it('accepts whole traits, and none', () => {
    expect(errs([trait])).toEqual([]);
    expect(errs(undefined)).toEqual([]);
  });

  it('reports a trait without its id, name or text, and traits that are no list', () => {
    expect(errs([trait, { ...trait, text: undefined }])).toEqual(['characters.taeho.traits.1.text: not a text']);
    expect(errs([{ ...trait, name: '' }])).toEqual(['characters.taeho.traits.0.name: not a text']);
    expect(errs('abc')).toEqual(['characters.taeho.traits: not a list']);
  });
});

describe('base pack content', () => {
  const base = loadBasePack();
  /** Chapter 1's 이벤트 장면 (통합 8): a place event and an attack for each of its four hunt places. */
  const EPISODES = [
    'ch1_ep_gym_place', 'ch1_ep_gym_attack', 'ch1_ep_redev_place', 'ch1_ep_redev_attack',
    'ch1_ep_sauna_place', 'ch1_ep_sauna_attack', 'ch1_ep_ballpark_place', 'ch1_ep_ballpark_attack',
  ];
  /** The stories before and after each 전담 의뢰 (통합 14), in the order the md files are read (by file name). */
  const COMMISSION_STORIES = ['ijun', 'mujin', 'taeho'].flatMap((c) => [`${c}_commission_before`, `${c}_commission_after`]);

  it('has the required shape', () => {
    expect(Object.keys(base.characters)).toEqual(['taeho', 'ijun', 'doyun', 'mujin', 'giseok']);
    expect(Object.keys(base.enemies)).toEqual([
      'dumbbell', 'treadmill', 'smith', 'heat_lump', 'mujin_rampage',
      'hot_stone', 'massage_chair', 'kiln', 'pitching_machine', 'roar_lump', 'ballpark_owner', 'heat_giant',
    ]);
    expect(Object.keys(base.augments)).toHaveLength(22);
    // 체력, 공격, 방어, 속도, and from 통합 할 일 15의 3 치명타율 and 반사율.
    expect(base.upgrades.map((u) => u.stat)).toEqual(['hp', 'atk', 'def', 'spd', 'crit', 'reflect']);
    expect(base.runs.ch1_hunt1.battles).toHaveLength(3);
    expect(base.runs.ch1_hunt1.completesQuest).toBe('q_ch1_hunt1');
    expect(base.scenes.ch1_intro.requires).toEqual([]);
    expect(base.scripts[base.scenes.ch1_intro.script].some((l) => l.end)).toBe(true);
    expect(base.characters.taeho.base.atk).toBeLessThan(25);
    expect(base.characters.taeho.outfits[1].requires).toEqual([{ kind: 'stat', char: 'taeho', stat: 'hp', gte: 140 }]);
  });

  it('has the real cast: stats, aka and the joins of the three who join later', () => {
    const c = base.characters;
    expect(c.taeho).toMatchObject({ name: '강태호', aka: ['태호'], base: { hp: 130, atk: 14, def: 12, spd: 8, crit: 0.03, reflect: 0 } });
    expect(c.ijun).toMatchObject({ name: '백이준', aka: ['이준'], base: { hp: 90, atk: 21, def: 5, spd: 14, crit: 0.12, reflect: 0 } });
    expect(c.doyun).toMatchObject({ name: '서도윤', aka: ['도윤'], base: { hp: 95, atk: 13, def: 7, spd: 11, crit: 0.05, reflect: 0 } });
    expect(c.mujin).toMatchObject({ name: '무진', base: { hp: 110, atk: 18, def: 6, spd: 10, crit: 0.06, reflect: 0.25 } });
    expect(c.mujin.aka).toBeUndefined();
    expect(c.giseok).toMatchObject({ name: '한기석', aka: ['기석'], base: { hp: 125, atk: 15, def: 11, spd: 7, crit: 0.04, reflect: 0 } });
    expect(c.taeho.joins).toBeUndefined();
    expect(c.ijun.joins).toBeUndefined();
    expect(c.doyun.joins).toEqual([{ kind: 'flag', id: 'join_doyun' }]);
    expect(c.mujin.joins).toEqual([{ kind: 'flag', id: 'join_mujin' }]);
    expect(c.giseok.joins).toEqual([{ kind: 'flag', id: 'join_giseok' }]);
    for (const ch of Object.values(c)) expect(ch.portrait).toBe(`${ch.id}_portrait`);
  });

  it('gives every character three starting skills, one to learn, three traits (seven for 태호, 이준 and 무진) and a damage ultimate', () => {
    // 방벽, 조율, 수화, 중압 are canonical (the cast doc); the other names are ours, still open to change.
    const names: Record<string, [string[], string, string]> = {
      taeho: [['어깨치기', '붙들기', '방벽'], '맞불', '방벽 돌진'],
      ijun: [['로우킥', '가속 연타', '풀스윙 훅'], '더킹', '풀 액셀'],
      doyun: [['손목 꺾기', '조율', '맥 짚기'], '전체 조율', '역류 조율'],
      mujin: [['할퀴기', '수화', '물어뜯기'], '하울링', '야성 해방'],
      giseok: [['짓누르기', '중압', '배치기'], '버팀목', '중력 붕괴'],
    };
    for (const [id, [start, learned, ult]] of Object.entries(names)) {
      const ch = base.characters[id];
      expect(ch.skills.map((s) => base.skills[s].name), id).toEqual(start);
      expect((ch.learns ?? []).map((l) => base.skills[l.skill].name), id).toEqual([learned]);
      // 통합 할 일 15의 3 gave the three who can join four more, after level 6 (spec 2026-12-30-late-traits-design).
      expect(ch.traits, id).toHaveLength(['taeho', 'ijun', 'mujin'].includes(id) ? 7 : 3);
      expect(base.skills[ch.ultimate ?? ''].name, id).toBe(ult);
      expect(base.skills[ch.ultimate ?? ''].kind, id).toBe('damage');
      expect(ch.skills[0], id).toBe(`${id}_strike`);
      // The basic attack is always there to press: it costs no 열기 and has no cooldown.
      expect(base.skills[ch.skills[0]], id).toMatchObject({ kind: 'damage', heat: 1, cooldown: 0 });
      // Between them, what he starts with strikes at least two of the three types.
      expect(new Set(ch.skills.map((s) => base.skills[s].type).filter(Boolean)).size, id).toBeGreaterThanOrEqual(2);
    }
    expect(base.characters.taeho.traits?.[0]).toMatchObject({ name: '내화', level: 2, resist: { fire: 0.6 } });
    for (const s of Object.values(base.skills)) expect(s.text, s.id).toBeTruthy();
  });

  it('gives every enemy a weakness the first two can strike, and 자세 to break', () => {
    const types = new Set(['taeho', 'ijun'].flatMap((c) => base.characters[c].skills.map((s) => base.skills[s].type)));
    for (const e of Object.values(base.enemies)) {
      expect((e.weak ?? []).some((t) => types.has(t)), e.id).toBe(true);
      expect(e.posture, e.id).toBeGreaterThan(0);
      // A gathered attack is always followed by the hit it announces.
      for (const pattern of [e.pattern, e.rage?.pattern ?? []]) {
        pattern.forEach((s, i) => {
          if (base.skills[s].kind === 'charge') expect(base.skills[pattern[(i + 1) % pattern.length]].kind, `${e.id} ${s}`).toBe('damage');
        });
      }
    }
  });

  it('has the first hunt: the Muscle Factory with its three enemies', () => {
    expect(base.runs.ch1_hunt1.battles).toEqual([['dumbbell'], ['dumbbell', 'treadmill'], ['smith']]);
    expect(base.runs.ch1_hunt1.name).toBe('머슬팩토리');
    expect(runTitle(base, 'ch1_hunt1')).toBe('머슬팩토리 토벌');
    expect(['dumbbell', 'treadmill', 'smith'].map((e) => base.enemies[e].name)).toEqual(['폭주 덤벨', '폭주 러닝머신', '스미스 머신']);
    expect(['e_bite', 'e_smash', 'e_brace'].map((s) => base.skills[s].name)).toEqual(['들이받기', '전력 질주', '버티기']);
  });

  it("has 무진's rampage: his story, the hunt that ends with him, and the scene after it where he joins", () => {
    expect(base.scenes.ch1_mujin).toMatchObject({ kind: 'story', char: 'mujin', next: { run: 'ch1_mujin' }, requires: [{ kind: 'quest', id: 'q_ch1_hunt1' }] });
    expect(base.runs.ch1_mujin).toMatchObject({
      name: '재개발 구역', completesQuest: 'q_ch1_mujin', next: { scene: 'ch1_mujin_join' },
      battles: [['heat_lump', 'heat_lump'], ['heat_lump', 'heat_lump', 'heat_lump'], ['mujin_rampage']],
    });
    expect(['heat_lump', 'mujin_rampage'].map((e) => base.enemies[e].name)).toEqual(['염 덩어리', '폭주한 무진']);
    expect(base.scenes.ch1_mujin_join).toMatchObject({ kind: 'story', char: 'mujin', onComplete: { setFlags: ['join_mujin'] } });
    // 무진 is the third to join (user, 2026-12-21): the placeholder scene no longer sets his flag.
    expect(base.scenes.join_stub.onComplete.setFlags).toEqual(['join_doyun', 'join_giseok']);
    // The two bridge scenes (n10 「첫 출동」, n11 「첫 과열」) go in after 발령 and after the first hunt; the minigame
    // row n4, which only ever said 준비 중, is gone (spec 2026-12-26-chapter-advance-design §1); the rest of
    // chapter 1 (n12 to n17, §2) goes after 무진's join and before the 결속 장면, and the three 전담 의뢰
    // rows (n18 to n20, 통합 14) come last: 19 rows.
    expect(base.chapters.ch1.nodes.map((n) => n.id)).toEqual([
      'n1', 'n10', 'n2', 'n11', 'n3', 'n7', 'n8', 'n9', 'n12', 'n13', 'n14', 'n15', 'n16', 'n17', 'n5', 'n6', 'n18', 'n19', 'n20',
    ]);
    expect(base.chapters.ch1.nodes.some((n) => n.type === 'minigame')).toBe(false);
    expect(base.chapters.ch1.nodes.find((n) => n.id === 'n7')!.requires).toEqual([{ kind: 'sceneSeen', id: 'ch1_firstheat' }]);
    for (const id of ['ch1_mujin', 'ch1_mujin_join']) expect(base.scripts[id].some((l) => l.end === true), id).toBe(true);
  });

  it('has the two later chapter 1 hunts, the bathhouse and the ballpark, and the rematch in the redevelopment zone', () => {
    const r = base.runs;
    expect(Object.keys(r)[0]).toBe('ch1_hunt1');
    expect(r.ch1_sauna).toMatchObject({
      name: '찜질방', stage: 'sauna', completesQuest: 'q_ch1_sauna',
      battles: [['hot_stone', 'hot_stone'], ['massage_chair', 'hot_stone'], ['kiln']],
    });
    expect(r.ch1_ballpark).toMatchObject({
      name: '야구장', stage: 'ballpark', completesQuest: 'q_ch1_ballpark',
      battles: [['pitching_machine', 'roar_lump'], ['roar_lump', 'roar_lump', 'pitching_machine'], ['ballpark_owner']],
    });
    // The rematch is 재개발 구역 again with 거대 염 덩어리 at its end: same pay, no quest, and nothing before or after it.
    expect(r.ch1_mujin_rematch).toMatchObject({
      name: '재개발 구역 정리', stage: r.ch1_mujin.stage, rewards: r.ch1_mujin.rewards, par: 14,
      battles: [...r.ch1_mujin.battles.slice(0, 2), ['heat_giant']],
    });
    for (const id of ['ch1_sauna', 'ch1_ballpark', 'ch1_mujin_rematch']) {
      expect(r[id], id).toMatchObject({ augmentChoices: 3, openingPick: true });
      expect(r[id].par, id).toBeGreaterThan(0);
    }
    // The bathhouse and the ballpark open on no scene and stand in for no other hunt; what follows
    // them (`next`: their after scenes, and later after-hunt events) is the chapter's, so it is not
    // pinned here. The rematch stands in for 재개발 구역 (spec §6): nothing before or after it, no
    // rematch of its own and no quest.
    for (const id of ['ch1_sauna', 'ch1_ballpark']) {
      for (const k of ['intro', 'rematch']) expect(k in r[id], `${id}.${k}`).toBe(false);
    }
    for (const k of ['next', 'intro', 'rematch', 'completesQuest']) expect(k in r.ch1_mujin_rematch, `ch1_mujin_rematch.${k}`).toBe(false);
    // Each new hunt pays a little more than the one before it.
    for (const k of ['exp', 'currency'] as const) {
      expect(r.ch1_sauna.rewards[k] ?? 0, k).toBeGreaterThan(r.ch1_mujin.rewards[k] ?? 0);
      expect(r.ch1_ballpark.rewards[k] ?? 0, k).toBeGreaterThan(r.ch1_sauna.rewards[k] ?? 0);
    }
    const e = base.enemies;
    expect(['hot_stone', 'massage_chair', 'kiln', 'pitching_machine', 'roar_lump', 'ballpark_owner', 'heat_giant'].map((id) => e[id].name)).toEqual([
      '달궈진 맥반석', '폭주 안마의자', '불가마', '폭주 피칭머신', '함성 덩어리', '구장의 주인', '거대 염 덩어리',
    ]);
    // Each boss changes how it fights when it rages, not only where in its pattern it stands.
    for (const boss of ['kiln', 'ballpark_owner', 'heat_giant']) {
      expect(e[boss].rage, boss).toBeDefined();
      expect(e[boss].rage!.pattern, boss).not.toEqual(e[boss].pattern);
    }
    // 태호 shrugs off fire from level 2, so the bathhouse hits with more than fire.
    const sauna = new Set(r.ch1_sauna.battles.flat().flatMap((id) => [...e[id].pattern, ...(e[id].rage?.pattern ?? [])]));
    const elements = new Set([...sauna].filter((s) => base.skills[s].kind === 'damage').map((s) => base.skills[s].element ?? 'none'));
    expect(elements.has('fire')).toBe(true);
    expect([...elements].some((el) => el !== 'fire')).toBe(true);
  });

  it('reads every character\'s line pools from lines-<char>.md: twenty greetings, and heat, care and calm lines', () => {
    for (const c of Object.keys(base.characters)) {
      expect(base.scripts[`greet_${c}`], c).toHaveLength(20);
      for (const k of ['heat', 'calm', 'care_talk', 'care_meal', 'care_rest', 'care_train']) {
        expect(base.scripts[`${k}_${c}`]?.length ?? 0, `${k}_${c}`).toBeGreaterThan(0);
      }
      expect(base.scripts[`greet_${c}`].every((l) => l.speaker !== undefined && !l.choice), c).toBe(true);
    }
  });

  it('validatePack flags a run whose next scene is unknown', () => {
    const p = loadBasePack();
    p.runs.ch1_mujin.next = { scene: 'ghost' };
    expect(validatePack(p)).toContain("runs.ch1_mujin.next: unknown scene 'ghost'");
  });

  it('validatePack flags a run whose intro scene is unknown', () => {
    // Arrange
    const p = loadBasePack();
    p.runs.ch1_mujin.intro = { scene: 'ghost' };

    // Act / Assert
    expect(validatePack(p)).toContain("runs.ch1_mujin.intro: unknown scene 'ghost'");
  });

  it('validatePack flags a run whose intro is not a story scene', () => {
    // Arrange: an adult scene there would open past its own conditions.
    const p = loadBasePack();
    p.runs.ch1_mujin.intro = { scene: 'taeho_adult_1' };

    // Act / Assert
    expect(validatePack(p)).toEqual(["runs.ch1_mujin.intro: scene 'taeho_adult_1' is not a story scene"]);
  });

  it('validatePack flags a run whose intro raises 히트: its end goes straight into the sortie', () => {
    // Arrange: 「첫 출동」 overheating 태호 would stop the hunt it leads into; lowering 히트 there is fine.
    const p = loadBasePack();
    p.scenes.ch1_amp.onComplete = { heat: [{ char: 'ijun', delta: -10 }, { char: 'taeho', delta: 100 }] };
    const lowers = loadBasePack();
    lowers.scenes.ch1_amp.onComplete = { heat: { char: 'taeho', delta: -10 } };

    // Act / Assert
    expect(validatePack(p)).toEqual(['runs.ch1_hunt1.intro: its scene raises 히트, which can stop the sortie it leads into']);
    expect(validatePack(lowers)).toEqual([]);
  });

  it('has the bridge scenes: 「첫 출동」 before the first hunt, 「첫 과열」 after it, chaining into 태호 1단계', () => {
    expect(base.runs.ch1_hunt1).toMatchObject({ intro: { scene: 'ch1_amp' }, next: { scene: 'ch1_firstheat' } });
    expect(base.scenes.ch1_amp).toMatchObject({ kind: 'story', script: 'ch1_amp', requires: [], onComplete: {} });
    expect(base.scenes.ch1_firstheat).toMatchObject({
      kind: 'story', script: 'ch1_firstheat', requires: [{ kind: 'quest', id: 'q_ch1_hunt1' }], next: { scene: 'taeho_adult_1' },
    });
    // 「첫 과열」 brings 태호 to 과열 on its first view (onComplete.heat, at least overheatAt), and 이준, whom
    // 태호 releases off-screen, to 0; 태호's 1단계 then releases his
    expect(base.scenes.ch1_firstheat.onComplete).toEqual({ heat: [{ char: 'taeho', delta: 100 }, { char: 'ijun', delta: -100 }] });
    expect(base.scenes.taeho_adult_1.requires).toEqual([{ kind: 'quest', id: 'q_ch1_hunt1' }, { kind: 'sceneSeen', id: 'ch1_firstheat' }]);
    for (const id of ['ch1_amp', 'ch1_firstheat']) expect(base.scripts[id].some((l) => l.end === true), id).toBe(true);
    expect(base.chapters.ch1.nodes.find((n) => n.id === 'n10')).toEqual({ id: 'n10', type: 'scene', ref: 'ch1_amp', requires: [{ kind: 'sceneSeen', id: 'ch1_intro' }] });
    expect(base.chapters.ch1.nodes.find((n) => n.id === 'n11')).toEqual({ id: 'n11', type: 'scene', ref: 'ch1_firstheat', requires: [{ kind: 'quest', id: 'q_ch1_hunt1' }] });
    expect(sceneTitle(base, 'ch1_amp')).toBe('제1장 2화 「첫 출동」');
    expect(sceneTitle(base, 'ch1_firstheat')).toBe('제1장 3화 「첫 과열」');
  });

  it('gives 「첫 과열」 changes as large as overheatAt, so 태호 ends at 과열 and 이준 at 0 from any 히트', () => {
    // Arrange: the data writes the deltas as numbers, so a higher overheatAt in data/config.json would
    // leave 태호 at 달아오름 and 이준 above 0; this pins them to the gauge's full length.
    const heat = sceneHeat(base.scenes.ch1_firstheat);
    const delta = (char: string): number => heat.filter((h) => h.char === char).reduce((n, h) => n + h.delta, 0);

    // Act / Assert
    expect(delta('taeho')).toBeGreaterThanOrEqual(defaultTuning.overheatAt);
    expect(delta('ijun')).toBeLessThanOrEqual(-defaultTuning.overheatAt);
  });

  it('ends chapter 1 with 「불가마」, 찜질방, 「김 서린 휴게실」, 「구장의 주인」, 야구장 and 「결산」, then opens chapter 2 (spec §2)', () => {
    // Each story opens the hunt after it and each hunt's first win plays the story after it.
    const cond = (kind: string, id: string) => ({ kind, id });
    expect(base.scenes.ch1_sauna).toMatchObject({ kind: 'story', script: 'ch1_sauna', requires: [cond('sceneSeen', 'ch1_mujin_join')], next: { run: 'ch1_sauna' }, onComplete: {} });
    expect(base.scenes.ch1_sauna_after).toMatchObject({ kind: 'story', script: 'ch1_sauna_after', requires: [cond('quest', 'q_ch1_sauna')], onComplete: {} });
    expect(base.scenes.ch1_ballpark).toMatchObject({ kind: 'story', script: 'ch1_ballpark', requires: [cond('sceneSeen', 'ch1_sauna_after')], next: { run: 'ch1_ballpark' }, onComplete: {} });
    expect(base.scenes.ch1_finale).toMatchObject({ kind: 'story', script: 'ch1_finale', requires: [cond('quest', 'q_ch1_ballpark')], onComplete: {} });
    for (const id of ['ch1_sauna_after', 'ch1_finale']) expect('next' in base.scenes[id], id).toBe(false);
    expect(base.runs.ch1_sauna.next).toEqual({ scene: 'ch1_sauna_after' });
    expect(base.runs.ch1_ballpark.next).toEqual({ scene: 'ch1_finale' });
    const nodes = base.chapters.ch1.nodes;
    expect(nodes.slice(nodes.findIndex((n) => n.id === 'n12'), nodes.findIndex((n) => n.id === 'n17') + 1)).toEqual([
      { id: 'n12', type: 'scene', ref: 'ch1_sauna', requires: [cond('sceneSeen', 'ch1_mujin_join')] },
      { id: 'n13', type: 'run', ref: 'ch1_sauna', requires: [cond('sceneSeen', 'ch1_sauna')] },
      { id: 'n14', type: 'scene', ref: 'ch1_sauna_after', requires: [cond('quest', 'q_ch1_sauna')] },
      { id: 'n15', type: 'scene', ref: 'ch1_ballpark', requires: [cond('sceneSeen', 'ch1_sauna_after')] },
      { id: 'n16', type: 'run', ref: 'ch1_ballpark', requires: [cond('sceneSeen', 'ch1_ballpark')] },
      { id: 'n17', type: 'scene', ref: 'ch1_finale', requires: [cond('quest', 'q_ch1_ballpark')] },
    ]);
    // Chapter 1 ends once 「결산」 is seen; chapter 2 waits after it with nothing yet (준비 중).
    expect(base.chapters.ch1.nextRequires).toEqual([cond('sceneSeen', 'ch1_finale')]);
    expect(Object.keys(base.chapters)).toEqual(['ch1', 'ch2']);
    expect(base.chapters.ch2).toEqual({ id: 'ch2', title: '제2장', nodes: [], nextRequires: [] });
    // The new stories are 6화 to 9화 with their md titles; 1화 to 5화 keep their numbers.
    expect(['ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin', 'ch1_mujin_join', 'ch1_sauna', 'ch1_sauna_after', 'ch1_ballpark', 'ch1_finale'].map((id) => sceneTitle(base, id))).toEqual([
      '제1장 1화 「발령」', '제1장 2화 「첫 출동」', '제1장 3화 「첫 과열」', '제1장 4화 「수상한 지원자」', '제1장 5화 「늑대의 체온」',
      '제1장 6화 「불가마」', '제1장 7화 「김 서린 휴게실」', '제1장 8화 「구장의 주인」', '제1장 9화 「결산」',
    ]);
    for (const id of ['ch1_sauna', 'ch1_sauna_after', 'ch1_ballpark', 'ch1_finale']) expect(base.scripts[id].some((l) => l.end === true), id).toBe(true);
  });

  it('leaves the chapter title out of a title shown in a card that names the chapter (inChapter)', () => {
    const ch1 = base.chapters.ch1.title;
    expect(inChapter(sceneTitle(base, 'ch1_sauna_after'), ch1)).toBe('7화 「김 서린 휴게실」');
    // A hunt's title, another chapter's title, a title that only starts with the same letters, no chapter: as they are.
    expect(inChapter(runTitle(base, 'ch1_sauna'), ch1)).toBe(runTitle(base, 'ch1_sauna'));
    expect(inChapter('제2장 1화 「새 지부」', ch1)).toBe('제2장 1화 「새 지부」');
    expect(inChapter(`${ch1}의 끝`, ch1)).toBe(`${ch1}의 끝`);
    expect(inChapter(sceneTitle(base, 'ch1_intro'), undefined)).toBe(sceneTitle(base, 'ch1_intro'));
  });

  it('reads the story scripts from the md files: prologue and 발령, no held script, valid', () => {
    expect(base.scenes.prologue_world).toMatchObject({ kind: 'story', script: 'prologue_world', title: '프롤로그', requires: [] });
    // only what a script revision cannot change: the text itself is pinned on the frozen copies in tests/unit/fixtures/scripts
    for (const sc of Object.values(base.scenes)) expect(base.scripts[sc.script], sc.script).toBeDefined();
    for (const id of ['prologue_world', 'ch1_intro']) {
      expect(base.scripts[id].some((l) => l.end === true), `${id} has an end line`).toBe(true);
    }
    expect(base.scripts.ch1_dispatch).toBeUndefined();
    expect(base.scripts.ch1_overheat).toBeUndefined();
    const pools = /^(greet|heat|calm|guide|care_[a-z]+)_[a-z]+$|^guide_lobby_care$/;
    expect(Object.keys(base.scripts).filter((id) => !pools.test(id))).toEqual([
      'taeho_adult_1', 'taeho_adult_2', 'ijun_adult_1', 'ijun_adult_2', 'mujin_adult_1', 'mujin_adult_2',
      'taeho_adult_3', 'ijun_adult_3', 'mujin_adult_3', ...EPISODES,
      'prologue_world', 'ch1_intro', 'ch1_mujin', 'ch1_mujin_join', 'ch1_sauna', 'ch1_sauna_after', 'ch1_ballpark', 'ch1_finale',
      'ch1_amp', 'ch1_firstheat', ...COMMISSION_STORIES,
    ]);
    // The care guide's line pools (core/careLead.ts CARE_GUIDE_POOLS, spec §5): read though no scene names them.
    for (const id of ['guide_lobby_care', 'guide_care']) expect(base.scripts[id]?.length, id).toBeGreaterThan(0);
    expect(validatePack(base)).toEqual([]);
    expect(sceneTitle(base, 'prologue_world')).toBe('프롤로그');
  });

  it('castOf maps each name and alias to the character id', () => {
    const cast = castOf(base);
    expect(cast).toMatchObject({ 강태호: 'taeho', 태호: 'taeho', 백이준: 'ijun', 이준: 'ijun', 무진: 'mujin', 기석: 'giseok' });
    expect(Object.keys(cast)).toHaveLength(9);
  });

  it('validatePack flags a script title that is not text', () => {
    // Arrange
    const pk = loadBasePack();
    pk.scriptTitles = { ch1_intro: 3 as unknown as string };

    // Act / Assert
    expect(validatePack(pk)).toEqual(['scriptTitles.ch1_intro: not text']);
  });

  it('gives the base pack the titles its script md headings show (critique 47)', () => {
    const base = loadBasePack();
    for (const id of ['ch1_intro', 'ch1_mujin', 'ch1_mujin_join']) expect(base.scriptTitles?.[id], id).toMatch(/\S/);
    expect(sceneTitle(base, 'ch1_intro')).toBe(`제1장 1화 「${base.scriptTitles!.ch1_intro}」`);
  });

  it('validatePack flags a line goto out of range', () => {
    const p = loadBasePack();
    p.scripts.ch1_intro[0].goto = 9999;
    expect(validatePack(p)).toContain('scripts.ch1_intro.goto: out of range 9999');
  });

  it('lists the story scenes, then every character\'s adult scenes by stage, with placeholder text only', () => {
    // join_stub only sets the join flags of 도윤 and 기석 until their join scenes are written; it is in no chapter.
    expect(Object.keys(base.scenes)).toEqual([
      'prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin', 'ch1_mujin_join',
      'ch1_sauna', 'ch1_sauna_after', 'ch1_ballpark', 'ch1_finale',
      'taeho_commission_before', 'taeho_commission_after', 'ijun_commission_before', 'ijun_commission_after',
      'mujin_commission_before', 'mujin_commission_after', 'join_stub',
      'taeho_adult_1', 'taeho_adult_2', 'ijun_adult_1', 'ijun_adult_2', 'mujin_adult_1', 'mujin_adult_2',
      'taeho_adult_3', 'ijun_adult_3', 'mujin_adult_3', ...EPISODES,
    ]);
    expect(base.scenes.ch1_intro.char).toBe('taeho');
    expect(base.chapters.ch1.nodes.find((n) => n.id === 'n3')!.ref).toBe('taeho');
    for (const char of ['taeho', 'ijun', 'mujin']) {
      const ids = [1, 2, 3].map((stage) => `${char}_adult_${stage}`);
      ids.forEach((id, i) => {
        expect(base.scenes[id], id).toMatchObject({ kind: 'adult', char, stage: i + 1, script: id });
        // the repository holds the 2-line dummy only (the real script lives on the content server)
        expect(base.scripts[id], id).toEqual([
          { text: `[성인 장면 더미 ${i + 1}단계]`, cg: `cg_dummy_${i + 1}` },
          { text: `[성인 장면 더미 ${i + 1}단계 끝]`, end: true },
        ]);
      });
    }
    // 통합 8's 이벤트 장면: the same 2-line dummy with no picture (the 틀 lives on the content server).
    for (const id of EPISODES) {
      expect(base.scenes[id], id).toMatchObject({ kind: 'episode', script: id, onComplete: {} });
      expect(base.scripts[id], id).toEqual([
        { text: `[이벤트 장면 더미 「${base.scenes[id].title}」]` },
        { text: `[이벤트 장면 더미 「${base.scenes[id].title}」 끝]`, end: true },
      ]);
    }
  });

  it('gates every bond scene on more than affection, each stage past 1 on the one before, and gives every bonded character an affection goal', () => {
    // Arrange
    const adult = Object.values(base.scenes).filter((sc) => sc.kind === 'adult');
    const chars = [...new Set(adult.map((sc) => sc.char!))];

    // Act / Assert
    expect(chars).toEqual(['taeho', 'ijun', 'mujin']);
    for (const sc of adult) {
      // affection alone is a few care visits: each scene also asks for story, a stat or a join
      expect(sc.requires.some((c) => c.kind !== 'affection'), sc.id).toBe(true);
      if ((sc.stage ?? 1) > 1) {
        const before = adult.find((o) => o.char === sc.char && o.stage === sc.stage! - 1)!;
        expect(sc.requires, sc.id).toContainEqual({ kind: 'sceneSeen', id: before.id });
      }
    }
    // 통합 14: each 3단계 also asks for its 전담 의뢰 won and the story after it seen (the story chains into it)
    for (const char of chars) {
      const run = `${char}_commission`;
      expect(base.scenes[`${char}_adult_3`].requires, char).toEqual([
        { kind: 'sceneSeen', id: `${char}_adult_2` }, { kind: 'quest', id: base.runs[run].completesQuest }, { kind: 'sceneSeen', id: `${run}_after` },
      ]);
      expect(base.runs[run], run).toMatchObject({ commission: char, fixed: [char], intro: { scene: `${run}_before` }, next: { scene: `${run}_after` } });
      expect(base.scenes[`${run}_after`].next, run).toEqual({ scene: `${char}_adult_3` });
    }
    // the next 결속 bar (bond.ts nextBond) counts each scene's affection with its other conditions
    for (const char of chars) {
      const goals = adult.filter((sc) => sc.char === char).flatMap((sc) => sc.requires.filter((c) => c.kind === 'affection' && c.char === char));
      expect(goals.length, char).toBeGreaterThan(0);
    }
  });

  it('gives every character an ultimate of its own, outside its normal skills', () => {
    for (const ch of Object.values(base.characters)) expect(ch.skills, ch.id).not.toContain(ch.ultimate);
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

describe('base pack traits that reach the team', () => {
  // core/battle.ts teamPerk counts only standing allies, and reads aura and heatOnBreak in the
  // middle of a battle (heatMax and heatStart only at its start), so those two stop when he falls.
  it('say 서 있는 동안 on every trait whose team perk stops when he falls', () => {
    const base = loadBasePack();
    const live = Object.values(base.characters).flatMap((c) => c.traits ?? [])
      .filter((t) => (t.perks?.aura ?? 0) > 0 || (t.perks?.heatOnBreak ?? 0) > 0);
    expect(live.map((t) => t.name)).toEqual(expect.arrayContaining(['든든한 등', '무리 사냥']));
    for (const t of live) expect(t.text, t.name).toContain('서 있는 동안');
  });
});
