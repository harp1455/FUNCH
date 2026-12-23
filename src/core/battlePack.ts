// The repository's base pack without its scripts (spec 2026-12-23-seasons-ranking-board §5.2): the
// battle data the ranking server replays runs with. Static JSON imports only — never content.ts,
// baseScripts.ts or anything else that reads the md scripts through import.meta.glob — so a
// Cloudflare Worker (and plain Node with tools/balance/core-loader.mjs) can bundle it.
// content.ts loadBasePack builds on it.
import type { ContentPack } from './types';
import manifest from '../../data/base/manifest.json';
import characters from '../../data/base/characters.json';
import skills from '../../data/base/skills.json';
import enemies from '../../data/base/enemies.json';
import augments from '../../data/base/augments.json';
import runs from '../../data/base/runs.json';
import upgrades from '../../data/base/upgrades.json';
import scenes from '../../data/base/scenes.json';
import chapters from '../../data/base/chapters.json';

/**
 * The base pack (`data/base/*.json`) with no scripts at all (`scripts` is {}), as a fresh deep
 * copy. Scenes and chapters are there (their `script` ids name nothing in this pack), so it is
 * for the battle rules, not for validatePack or the story screen.
 * @example const rules = mergePacks([battleBasePack(), liveRules]);
 */
export function battleBasePack(): ContentPack {
  return structuredClone({
    id: manifest.id,
    version: manifest.version,
    characters, skills, enemies, augments, runs, scenes, chapters, upgrades,
    scripts: {},
  }) as ContentPack;
}
