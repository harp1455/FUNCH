import type { ContentPack } from '../../../src/core/types';
import manifest from './pack/manifest.json';
import characters from './pack/characters.json';
import skills from './pack/skills.json';
import enemies from './pack/enemies.json';
import augments from './pack/augments.json';
import runs from './pack/runs.json';
import upgrades from './pack/upgrades.json';
import scenes from './pack/scenes.json';
import chapters from './pack/chapters.json';
import scripts from './pack/scripts.json';

/**
 * Loads the frozen fixture pack (`tests/unit/fixtures/pack`), as a fresh deep copy.
 *
 * It is a byte copy of the shipped base pack as it was before the real story content
 * replaced it. Rule tests (battle, run, party, stats, story...) use it so that editing the
 * shipped content in `data/base` cannot break tests that check game rules; only tests whose
 * subject is the shipped pack itself use `loadBasePack()`.
 */
export function loadTestPack(): ContentPack {
  return structuredClone({
    id: manifest.id,
    version: manifest.version,
    characters, skills, enemies, augments, runs, scenes, chapters, upgrades, scripts,
  }) as ContentPack;
}
