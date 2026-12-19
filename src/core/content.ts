import type { Condition, ContentPack, UpgradeDef } from './types';
import manifest from '../../data/base/manifest.json';
import characters from '../../data/base/characters.json';
import skills from '../../data/base/skills.json';
import enemies from '../../data/base/enemies.json';
import augments from '../../data/base/augments.json';
import runs from '../../data/base/runs.json';
import upgrades from '../../data/base/upgrades.json';
import scenes from '../../data/base/scenes.json';
import chapters from '../../data/base/chapters.json';
import scripts from '../../data/base/scripts.json';

/** Loads the repository's base content pack (`data/base`), as a fresh deep copy. */
export function loadBasePack(): ContentPack {
  return structuredClone({
    id: manifest.id,
    version: manifest.version,
    characters, skills, enemies, augments, runs, scenes, chapters, upgrades, scripts,
  }) as ContentPack;
}

const COLLECTIONS = ['characters', 'skills', 'enemies', 'augments', 'runs', 'scenes', 'chapters', 'scripts'] as const;

/**
 * Merges packs in order: a later pack overrides an earlier one by id in each
 * collection; `upgrades` replace by `stat`; id/version come from the last pack.
 * Inputs are not mutated.
 */
export function mergePacks(packs: ContentPack[]): ContentPack {
  if (packs.length === 0) throw new Error('mergePacks: no packs');
  const last = packs[packs.length - 1];
  const out = structuredClone({ ...last, upgrades: [] as UpgradeDef[] }) as ContentPack;
  for (const c of COLLECTIONS) out[c] = {} as never;
  const ups = new Map<string, UpgradeDef>();
  for (const p of packs) {
    for (const c of COLLECTIONS) Object.assign(out[c], structuredClone(p[c]));
    for (const u of p.upgrades) ups.set(u.stat, structuredClone(u));
  }
  out.upgrades = [...ups.values()];
  return out;
}

/**
 * Checks every cross-reference in a pack. Returns messages formatted
 * `<collection>.<id>.<field>: unknown <kind> '<ref>'`; empty means valid.
 */
export function validatePack(p: ContentPack): string[] {
  const errs: string[] = [];
  const unknown = (where: string, kind: string, ref: string) => errs.push(`${where}: unknown ${kind} '${ref}'`);
  const need = (where: string, kind: string, ref: string, set: Record<string, unknown>) => {
    if (!(ref in set)) unknown(where, kind, ref);
  };

  const quests = new Set<string>();
  for (const r of Object.values(p.runs)) if (r.completesQuest) quests.add(r.completesQuest);
  const flags = new Set<string>();
  for (const s of Object.values(p.scenes)) for (const f of s.onComplete.setFlags ?? []) flags.add(f);
  for (const lines of Object.values(p.scripts)) {
    for (const l of lines) for (const c of l.choice ?? []) for (const f of c.set ?? []) flags.add(f);
  }

  const checkConds = (where: string, conds: Condition[]) => {
    for (const c of conds) {
      switch (c.kind) {
        case 'quest': if (!quests.has(c.id)) unknown(where, 'quest', c.id); break;
        case 'stat': case 'affection': need(where, 'character', c.char, p.characters); break;
        case 'flag': if (!flags.has(c.id)) unknown(where, 'flag', c.id); break;
        case 'sceneSeen': need(where, 'scene', c.id, p.scenes); break;
      }
    }
  };

  for (const ch of Object.values(p.characters)) {
    for (const s of ch.skills) need(`characters.${ch.id}.skills`, 'skill', s, p.skills);
    for (const o of ch.outfits) checkConds(`characters.${ch.id}.outfits`, o.requires);
  }
  for (const e of Object.values(p.enemies)) {
    for (const s of e.pattern) need(`enemies.${e.id}.pattern`, 'skill', s, p.skills);
  }
  for (const r of Object.values(p.runs)) {
    for (const b of r.battles) for (const e of b) need(`runs.${r.id}.battles`, 'enemy', e, p.enemies);
  }
  for (const s of Object.values(p.scenes)) {
    const w = `scenes.${s.id}`;
    need(`${w}.script`, 'script', s.script, p.scripts);
    if (s.char !== undefined) need(`${w}.char`, 'character', s.char, p.characters);
    if (s.onComplete.statBonus) need(`${w}.onComplete.statBonus`, 'character', s.onComplete.statBonus.char, p.characters);
    if (s.onComplete.affection) need(`${w}.onComplete.affection`, 'character', s.onComplete.affection.char, p.characters);
    checkConds(`${w}.requires`, s.requires);
  }
  for (const c of Object.values(p.chapters)) {
    for (const n of c.nodes) {
      const w = `chapters.${c.id}.nodes`;
      if (n.type === 'scene') need(w, 'scene', n.ref, p.scenes);
      else if (n.type === 'run') need(w, 'run', n.ref, p.runs);
      else if (n.type === 'interact') need(w, 'character', n.ref, p.characters);
      checkConds(w, n.requires);
    }
    checkConds(`chapters.${c.id}.nextRequires`, c.nextRequires);
  }
  for (const [id, lines] of Object.entries(p.scripts)) {
    for (const l of lines) {
      for (const c of l.choice ?? []) {
        if (!Number.isInteger(c.goto) || c.goto < 0 || c.goto >= lines.length) {
          errs.push(`scripts.${id}.choice.goto: out of range ${c.goto}`);
        }
        if (c.affection) need(`scripts.${id}.choice.affection`, 'character', c.affection.char, p.characters);
      }
    }
  }
  return errs;
}
