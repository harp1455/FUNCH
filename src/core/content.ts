import { scriptSources } from './baseScripts';
import { parseScriptsMd, scriptIdsOf } from './scriptMd';
import type { Condition, ContentPack, ScriptLine, SkillDef, UpgradeDef } from './types';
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

/**
 * Each character's `name` and `aka` entries mapped to its id: how a script's speaker label (the
 * md writes `**태호:**`) finds the character.
 * @example castOf(pack)['태호'] // 'taeho'
 */
export function castOf(pack: ContentPack): Record<string, string> {
  const cast: Record<string, string> = {};
  for (const c of Object.values(pack.characters)) {
    for (const label of [c.name, ...(c.aka ?? [])]) cast[label] = c.id;
  }
  return cast;
}

/**
 * Parses the md sources that hold a wanted script id and returns those scripts by id (every script
 * of a file counts, not only the header's). Sources holding no wanted id are never parsed. Throws
 * ScriptMdError on a typo, and an Error naming both files when two sources hold the same wanted id.
 * @example mdScripts({ 'a.md': md }, new Set(['ch1_intro']), castOf(pack))
 */
export function mdScripts(
  sources: Record<string, string>, wanted: ReadonlySet<string>, cast: Record<string, string>,
): Record<string, ScriptLine[]> {
  const out: Record<string, ScriptLine[]> = {};
  const from: Record<string, string> = {};
  for (const [path, md] of Object.entries(sources)) {
    if (!scriptIdsOf(md).some((id) => wanted.has(id))) continue;
    const file = path.replace(/^(\.\.\/)+/, '');
    for (const script of parseScriptsMd(md, { file, cast })) {
      if (!wanted.has(script.id)) continue;
      if (from[script.id]) throw new Error(`script id '${script.id}' is in two md files: ${from[script.id]} and ${file}`);
      from[script.id] = file;
      out[script.id] = script.lines;
    }
  }
  return out;
}

/**
 * Loads the repository's base content pack (`data/base`), as a fresh deep copy. A scene's script
 * is read from the md in design/narrative/scripts/ that holds its id, in the header or in a
 * further `## 제목 (`id`)` script of the file (the md wins over a JSON script of the same id); md files no scene names are never parsed. Throws ScriptMdError on
 * a typo in a used md.
 */
export function loadBasePack(): ContentPack {
  const pack = structuredClone({
    id: manifest.id,
    version: manifest.version,
    characters, skills, enemies, augments, runs, scenes, chapters, upgrades, scripts,
  }) as ContentPack;
  const cast = castOf(pack);
  const wanted = new Set(Object.values(pack.scenes).map((scene) => scene.script));
  Object.assign(pack.scripts, mdScripts(scriptSources, wanted, cast));
  return pack;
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
 * What the screens can lay out, which validatePack enforces: the story screen's choice rows
 * (StoryScene, docs/ui/ui-direction.md §3.11), an augment card's stat rows and the augment cards
 * dealt per pick (AugmentScene §3.9: one to three cards; a run offering 0 skips the pick).
 */
export const PACK_LIMITS = { choices: 3, augmentStats: 3, augmentChoices: 3 } as const;

/**
 * The targets each skill kind can be aimed at, as the battle engine (battle.ts) plays them: a
 * damage skill hits the other side (one foe or all of them); a heal or a guard goes to the
 * actor's own side (the weakest ally, or the actor itself).
 */
const TARGETS: Record<SkillDef['kind'], readonly SkillDef['target'][]> = {
  damage: ['enemy', 'allEnemies'],
  heal: ['ally', 'self'],
  guard: ['ally', 'self'],
};

/**
 * Checks every cross-reference in a pack, and that the battle engine and the screens can run it
 * (skill targets per kind, an ultimate that is a known skill outside the normal skills, non-empty
 * enemy patterns and run battles, PACK_LIMITS). Returns
 * messages `<collection>.<id>.<field>: <problem>` (e.g. `unknown <kind> '<ref>'`); empty means valid.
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

  for (const sk of Object.values(p.skills)) {
    if (!TARGETS[sk.kind]?.includes(sk.target)) errs.push(`skills.${sk.id}.target: a ${sk.kind} skill cannot target '${sk.target}'`);
  }
  for (const a of Object.values(p.augments)) {
    const n = Object.keys(a.mods).length;
    if (n > PACK_LIMITS.augmentStats) errs.push(`augments.${a.id}.mods: ${n} stats, at most ${PACK_LIMITS.augmentStats}`);
  }
  for (const ch of Object.values(p.characters)) {
    if (ch.aka !== undefined && !(Array.isArray(ch.aka) && ch.aka.every((a) => typeof a === 'string'))) {
      errs.push(`characters.${ch.id}.aka: not a list of strings`);
    }
    checkConds(`characters.${ch.id}.joins`, ch.joins ?? []);
    for (const s of ch.skills) need(`characters.${ch.id}.skills`, 'skill', s, p.skills);
    // The ultimate is a skill of its own (its kind's target rules are checked with every skill above).
    if (ch.ultimate !== undefined) {
      need(`characters.${ch.id}.ultimate`, 'skill', ch.ultimate, p.skills);
      if (ch.skills.includes(ch.ultimate)) errs.push(`characters.${ch.id}.ultimate: '${ch.ultimate}' is also in skills`);
    }
    for (const o of ch.outfits) checkConds(`characters.${ch.id}.outfits`, o.requires);
  }
  for (const e of Object.values(p.enemies)) {
    if (e.pattern.length === 0) errs.push(`enemies.${e.id}.pattern: empty`);
    for (const s of e.pattern) need(`enemies.${e.id}.pattern`, 'skill', s, p.skills);
  }
  for (const r of Object.values(p.runs)) {
    if (r.battles.length === 0) errs.push(`runs.${r.id}.battles: empty`);
    r.battles.forEach((b, i) => {
      if (b.length === 0) errs.push(`runs.${r.id}.battles: battle ${i} has no enemy`);
      for (const e of b) need(`runs.${r.id}.battles`, 'enemy', e, p.enemies);
    });
    const n = r.augmentChoices;
    if (!Number.isInteger(n) || n < 0 || n > PACK_LIMITS.augmentChoices) errs.push(`runs.${r.id}.augmentChoices: out of range ${n}`);
  }
  for (const s of Object.values(p.scenes)) {
    const w = `scenes.${s.id}`;
    need(`${w}.script`, 'script', s.script, p.scripts);
    if (s.char !== undefined) need(`${w}.char`, 'character', s.char, p.characters);
    if (s.onComplete.statBonus) need(`${w}.onComplete.statBonus`, 'character', s.onComplete.statBonus.char, p.characters);
    if (s.onComplete.affection) need(`${w}.onComplete.affection`, 'character', s.onComplete.affection.char, p.characters);
    checkConds(`${w}.requires`, s.requires);
    if (s.next) {
      if ('scene' in s.next) need(`${w}.next`, 'scene', s.next.scene, p.scenes);
      else need(`${w}.next`, 'run', s.next.run, p.runs);
    }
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
      const n = l.choice?.length ?? 0;
      if (n > PACK_LIMITS.choices) errs.push(`scripts.${id}.choice: ${n} choices, at most ${PACK_LIMITS.choices}`);
      for (const c of l.choice ?? []) {
        if (!Number.isInteger(c.goto) || c.goto < 0 || c.goto >= lines.length) {
          errs.push(`scripts.${id}.choice.goto: out of range ${c.goto}`);
        }
        if (c.affection) need(`scripts.${id}.choice.affection`, 'character', c.affection.char, p.characters);
      }
      if (l.goto !== undefined && (!Number.isInteger(l.goto) || l.goto < 0 || l.goto >= lines.length)) {
        errs.push(`scripts.${id}.goto: out of range ${l.goto}`);
      }
    }
  }
  return errs;
}
