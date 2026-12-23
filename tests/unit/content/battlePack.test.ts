// Vitest: the base pack without its scripts (src/core/battlePack.ts), which the ranking server
// bundles, and loadBasePack built on it giving the same pack as before (spec 2026-12-23 §5.2).
import { describe, expect, it } from 'vitest';
import { scriptSources } from '../../../src/core/baseScripts';
import { battleBasePack } from '../../../src/core/battlePack';
import { castOf, loadBasePack, mdScripts } from '../../../src/core/content';
import { poolIds } from '../../../src/core/lines';
import type { ContentPack } from '../../../src/core/types';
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
import { importGraph, usesGlob } from './importGraph';

/** loadBasePack as it was written before battlePack.ts (commit 1d439de), kept here to compare. */
function loadBasePackBefore(): ContentPack {
  const pack = structuredClone({
    id: manifest.id,
    version: manifest.version,
    characters, skills, enemies, augments, runs, scenes, chapters, upgrades, scripts,
  }) as ContentPack;
  const wanted = new Set([...Object.values(pack.scenes).map((scene) => scene.script), ...poolIds(Object.keys(pack.characters))]);
  Object.assign(pack.scripts, mdScripts(scriptSources, wanted, castOf(pack)));
  return pack;
}

describe('battleBasePack', () => {
  it('holds every data/base collection as its JSON, and no scripts', () => {
    // Act
    const pack = battleBasePack();

    // Assert
    expect(pack).toStrictEqual({
      id: manifest.id, version: manifest.version,
      characters, skills, enemies, augments, runs, scenes, chapters, upgrades, scripts: {},
    });
  });

  it('gives a fresh deep copy each call, so a change to one never reaches the next', () => {
    // Arrange
    const first = battleBasePack();
    const someChar = Object.keys(first.characters)[0];

    // Act
    first.characters[someChar].base.hp = -1;
    first.upgrades.length = 0;

    // Assert
    const second = battleBasePack();
    expect(second.characters[someChar].base.hp).toBeGreaterThan(0);
    expect(second.upgrades.length).toBeGreaterThan(0);
  });

  it('reaches only JSON data and pure modules, never the md scripts a Worker cannot bundle', () => {
    // Act
    const files = importGraph(new URL('../../../src/core/battlePack.ts', import.meta.url));

    // Assert
    const names = [...files.keys()].map((u) => u.replace(/^.*\/(src|data)\//, '$1/'));
    expect(names.filter((n) => n.startsWith('src/'))).toEqual(['src/core/battlePack.ts', 'src/core/types.ts']);
    expect(names.filter((n) => n.startsWith('data/')).every((n) => /^data\/base\/[a-z]+\.json$/.test(n))).toBe(true);
    for (const [url, text] of files) expect(usesGlob(text), url).toBe(false);
  });
});

describe('loadBasePack on battleBasePack', () => {
  it('is the same pack as before: every collection equal to the JSON, scripts with the md on top', () => {
    // Act
    const now = loadBasePack();

    // Assert
    expect(now).toStrictEqual(loadBasePackBefore());
    expect(Object.keys(now)).toEqual(Object.keys(loadBasePackBefore()));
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
