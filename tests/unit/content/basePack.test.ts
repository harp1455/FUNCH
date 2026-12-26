// Vitest: the repository's base pack (src/core/content.ts loadBasePack) is every data/base JSON
// collection as it is, with the md scripts over scripts.json, as a fresh deep copy each call.
import { describe, expect, it } from 'vitest';
import { scriptSources } from '../../../src/core/baseScripts';
import { GUIDE_POOLS } from '../../../src/core/battleGuide';
import { CARE_GUIDE_POOLS } from '../../../src/core/careLead';
import { castOf, loadBasePack, mdScripts } from '../../../src/core/content';
import { poolIds } from '../../../src/core/lines';
import manifest from '../../../data/base/manifest.json';
import characters from '../../../data/base/characters.json';
import skills from '../../../data/base/skills.json';
import enemies from '../../../data/base/enemies.json';
import augments from '../../../data/base/augments.json';
import runs from '../../../data/base/runs.json';
import upgrades from '../../../data/base/upgrades.json';
import scenes from '../../../data/base/scenes.json';
import chapters from '../../../data/base/chapters.json';
import scripts from '../../../data/base/scripts.json';

describe('loadBasePack', () => {
  it('holds every data/base collection as its JSON, with the md scripts over scripts.json and their titles, and no events', () => {
    // Arrange
    const wanted = new Set([...Object.values(scenes).map((s) => s.script), ...poolIds(Object.keys(characters)), ...GUIDE_POOLS, ...CARE_GUIDE_POOLS]);
    const titles: Record<string, string> = {};
    const md = mdScripts(scriptSources, wanted, castOf({ characters } as never), titles);

    // Act
    const pack = loadBasePack();

    // Assert
    expect(pack).toStrictEqual({
      id: manifest.id, version: manifest.version,
      characters, skills, enemies, augments, runs, scenes, chapters, upgrades,
      scripts: { ...scripts, ...md },
      scriptTitles: titles,
    });
    expect(Object.keys(pack)).toEqual(['id', 'version', 'characters', 'skills', 'enemies', 'augments', 'runs', 'scenes', 'chapters', 'upgrades', 'scripts', 'scriptTitles']);
  });

  it('gives a fresh deep copy each call, so a change to one never reaches the next', () => {
    // Arrange
    const first = loadBasePack();
    const someChar = Object.keys(first.characters)[0];

    // Act
    first.characters[someChar].base.hp = -1;
    first.upgrades.length = 0;

    // Assert
    const second = loadBasePack();
    expect(second.characters[someChar].base.hp).toBeGreaterThan(0);
    expect(second.upgrades.length).toBeGreaterThan(0);
  });

  it('does not share its scripts with the JSON module, so editing one pack leaves the next intact', () => {
    // Arrange
    const first = loadBasePack();
    const someScript = Object.keys(scripts)[0] as keyof typeof scripts;

    // Act
    first.scripts[someScript].length = 0;

    // Assert
    expect(loadBasePack().scripts[someScript].length).toBeGreaterThan(0);
    expect(scripts[someScript].length).toBeGreaterThan(0);
  });
});
