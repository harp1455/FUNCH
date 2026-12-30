import { scriptSources } from './baseScripts';
import { GUIDE_POOLS } from './battleGuide';
import { CARE_GUIDE_POOLS } from './careLead';
import { poolIds } from './lines';
import { conditionChecker, fixedAndEpisodeProblems, heatEntries } from './packCheck';
import { COLLECTIONS } from './packMerge';
import { PERK_KEYS } from './perks';
import { rematchProblems } from './rematch';
import { parseScriptsMd, scriptIdsOf } from './scriptMd';
import { STAT_KEYS } from './stats';
import type { AugmentDef, ChapterDef, Condition, ContentPack, ScriptLine, SkillDef } from './types';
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

// Moved to packMerge.ts, which events.ts and boot.ts share without this module's md scripts;
// every import from here keeps working.
export { COLLECTIONS, mergePacks } from './packMerge';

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
 * When `titles` is given, the title each wanted script shows (scriptMd.ts `shown`) is put in it by id.
 * @example mdScripts({ 'a.md': md }, new Set(['ch1_intro']), castOf(pack))
 */
export function mdScripts(
  sources: Record<string, string>, wanted: ReadonlySet<string>, cast: Record<string, string>,
  titles?: Record<string, string>,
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
      if (titles && script.shown !== undefined) titles[script.id] = script.shown;
    }
  }
  return out;
}

/**
 * Loads the repository's base content pack (`data/base`), as a fresh deep copy. A scene's script
 * is read from the md in design/narrative/scripts/ that holds its id, in the header or in a
 * further `## 제목 (`id`)` script of the file (the md wins over a JSON script of the same id), and so
 * is every character's line pool (lines.ts poolIds) and every battle guide's (battleGuide.ts GUIDE_POOLS); md files holding none of those ids are never parsed. The title each
 * md script shows goes in `scriptTitles` (the scenes' names, labels.ts sceneTitle). Throws ScriptMdError on
 * a typo in a used md.
 */
export function loadBasePack(): ContentPack {
  const pack = structuredClone({
    id: manifest.id,
    version: manifest.version,
    characters, skills, enemies, augments, runs, scenes, chapters, upgrades, scripts,
  }) as ContentPack;
  const cast = castOf(pack);
  // The scenes' scripts, and the line pools no scene names: every character's (lines.ts) and the
  // battle guides' (battleGuide.ts GUIDE_POOLS).
  const wanted = new Set([...Object.values(pack.scenes).map((scene) => scene.script), ...poolIds(Object.keys(pack.characters)), ...GUIDE_POOLS]);
  // The care guide's pools too (careLead.ts CARE_GUIDE_POOLS: the lobby's call, the care room's card).
  for (const id of CARE_GUIDE_POOLS) wanted.add(id);
  const titles: Record<string, string> = {};
  Object.assign(pack.scripts, mdScripts(scriptSources, wanted, cast, titles));
  pack.scriptTitles = titles;
  return pack;
}

/**
 * What the screens can lay out, which validatePack enforces: the story screen's choice rows
 * (StoryScene, docs/ui/ui-direction.md §3.11), an augment card's effect rows (its stat mods and
 * perks together), the augment cards dealt per pick (AugmentScene §3.9: one to three cards; a run
 * offering 0 skips the pick), the battle's skill cells (SkillBoard: a character's starting and
 * learned skills together) and the enemies that stand side by side (battleLayout enemySlots).
 */
export const PACK_LIMITS = { choices: 3, augmentStats: 3, augmentChoices: 3, skills: 4, enemies: 3 } as const;

/**
 * The targets each skill kind can be aimed at, as the battle engine (battle.ts) plays them: a
 * damage skill hits the other side (one foe or all of them); a heal or a guard goes to the
 * actor's own side (one ally, all of them, or the actor itself); an enemy gathers strength itself.
 */
const TARGETS: Record<SkillDef['kind'], readonly SkillDef['target'][]> = {
  damage: ['enemy', 'allEnemies'],
  heal: ['ally', 'allAllies', 'self'],
  guard: ['ally', 'allAllies', 'self'],
  charge: ['self'],
};

/** A pack's list field as a list: empty when it is missing or (reported apart) something else. */
const listOf = <T>(x: readonly T[] | undefined): readonly T[] => (Array.isArray(x) ? x : []);

const ATTACK_TYPES: readonly unknown[] = ['strike', 'rush', 'grip'];
const ELEMENTS: readonly unknown[] = ['fire', 'metal', 'claw'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const PLACES = ['left', 'center', 'right'];
const isPlaced = (v: unknown): boolean =>
  isObj(v) && typeof v.char === 'string' && PLACES.includes(v.pos as string) && (v.pose === undefined || typeof v.pose === 'string');
/** A finite number (a string "2" or JSON's 1e400 is not one). */
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isCount = (v: unknown): boolean => isNum(v) && v >= 0;
const isWhole = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0;
const isStat = (v: unknown): boolean => (STAT_KEYS as readonly unknown[]).includes(v);
const NODE_TYPES: readonly ChapterDef['nodes'][number]['type'][] = ['scene', 'run', 'minigame', 'interact'];
const RARITIES: readonly AugmentDef['rarity'][] = ['common', 'rare', 'epic'];
/** A choice's affection: a character id and a number to add. */
const isAffection = (v: unknown): boolean => isObj(v) && typeof v.char === 'string' && isNum(v.delta);

/**
 * The first line (in order) that the story can reach from line 0 but from which no path ends the
 * scene — a loop with no way out — or null when every reachable line can end. Follows story.ts
 * `advance`: a line with options goes to each option's `goto`; else `end` ends; else `goto`; else
 * the next line, and the last line ends. Jumps must already be in range.
 */
export function trappedLine(lines: readonly ScriptLine[]): number | null {
  const n = lines.length;
  const next = (i: number): number[] => {
    const l = lines[i];
    if (l.choice && l.choice.length > 0) return l.choice.map((c) => c.goto);
    if (l.end) return [];
    if (l.goto !== undefined) return [l.goto];
    return i >= n - 1 ? [] : [i + 1];
  };
  const ends = (i: number): boolean => next(i).length === 0;
  const reached = new Set<number>([0]);
  for (const todo = [0]; todo.length > 0; ) for (const j of next(todo.pop()!)) if (!reached.has(j)) { reached.add(j); todo.push(j); }
  const into: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) for (const j of next(i)) into[j].push(i);
  const canEnd = new Set<number>();
  const todo: number[] = [];
  for (let i = 0; i < n; i++) if (ends(i)) { canEnd.add(i); todo.push(i); }
  while (todo.length > 0) for (const k of into[todo.pop()!]) if (!canEnd.has(k)) { canEnd.add(k); todo.push(k); }
  for (let i = 0; i < n; i++) if (reached.has(i) && !canEnd.has(i)) return i;
  return null;
}

/**
 * Checks every cross-reference in a pack, and that the battle engine and the screens can run it
 * (skill targets per kind, an ultimate that is a known skill outside the normal skills, non-empty
 * enemy patterns and run battles, PACK_LIMITS). Returns
 * messages `<collection>.<id>.<field>: <problem>` (e.g. `unknown <kind> '<ref>'`); empty means valid.
 */
export function validatePack(p: ContentPack): string[] {
  const errs: string[] = [];
  const unknown = (where: string, kind: string, ref: string) => errs.push(`${where}: unknown ${kind} '${ref}'`);
  // Own keys only: `in` also finds Object.prototype keys ('toString', '__proto__'), and such an id
  // would reach the save (fatigue { toString: NaN }) that the next launch cannot read (Review I-1).
  const need = (where: string, kind: string, ref: string, set: Record<string, unknown>) => {
    if (!Object.hasOwn(set, ref)) unknown(where, kind, ref);
  };

  // Review P-04: every id, flag and quest below is kept in the save as text; one that is not text
  // (flags [1]) makes the next launch unable to read the save (save.ts isProgress), so it starts over.
  // Season events are checked apart (events.ts eventProblems): a bad one is dropped, not the pack.
  for (const c of COLLECTIONS) {
    if (c === 'scripts' || c === 'scriptTitles' || c === 'scriptTeasers' || c === 'events') continue;
    for (const [key, rec] of Object.entries(p[c] as Record<string, unknown>)) {
      if (!isObj(rec) || rec.id !== key) errs.push(`${c}.${key}.id: not '${key}'`);
    }
  }
  for (const r of Object.values(p.runs)) {
    if (r.completesQuest !== undefined && typeof r.completesQuest !== 'string') errs.push(`runs.${r.id}.completesQuest: not text`);
  }
  for (const s of Object.values(p.scenes)) {
    if (s.onComplete.setFlags !== undefined && !isStrList(s.onComplete.setFlags)) errs.push(`scenes.${s.id}.onComplete.setFlags: not a list of flags`);
  }
  for (const ch of Object.values(p.characters)) {
    if (!ch.outfits.every((o) => isObj(o) && typeof o.id === 'string')) errs.push(`characters.${ch.id}.outfits: an outfit id is not text`);
  }

  const conditionErrs = conditionChecker(p);
  const checkConds = (where: string, conds: Condition[]) => {
    errs.push(...conditionErrs(where, conds));
  };
  // The battle adds and multiplies these: a "100" joins as text ("1000" hp), a missing one is NaN
  // (a fight won or lost at once). `hp` above 0, or the unit falls before the first turn.
  const checkBase = (where: string, base: unknown) => {
    for (const k of STAT_KEYS) {
      const v = isObj(base) ? base[k] : undefined;
      if (k === 'hp' ? !(isNum(v) && v > 0) : !isCount(v)) errs.push(`${where}.base.${k}: not a number ${k === 'hp' ? 'above 0' : '0 or more'}`);
    }
  };
  const checkMods = (where: string, mods: unknown) => {
    if (!isObj(mods)) return void errs.push(`${where}: not a set of stat numbers`);
    for (const [k, v] of Object.entries(mods)) {
      if (!isStat(k)) errs.push(`${where}: unknown stat '${k}'`);
      else if (!isNum(v)) errs.push(`${where}: '${k}' is not a number`);
    }
  };

  const checkPerks = (where: string, perks: unknown) => {
    for (const [k, v] of Object.entries(perks ?? {})) {
      if (!(PERK_KEYS as readonly string[]).includes(k)) errs.push(`${where}: unknown perk '${k}'`);
      else if (!isNum(v)) errs.push(`${where}: '${k}' is not a number`);
    }
  };
  for (const sk of Object.values(p.skills)) {
    const w = `skills.${sk.id}`;
    if (!TARGETS[sk.kind]?.includes(sk.target)) errs.push(`${w}.target: a ${sk.kind} skill cannot target '${sk.target}'`);
    if (!isCount(sk.power)) errs.push(`${w}.power: not a number 0 or more`);
    if (!isWhole(sk.cooldown)) errs.push(`${w}.cooldown: not a whole number 0 or more`);
    if (sk.type !== undefined && !ATTACK_TYPES.includes(sk.type)) errs.push(`${w}.type: unknown attack type '${sk.type}'`);
    if (sk.element !== undefined && !ELEMENTS.includes(sk.element)) errs.push(`${w}.element: unknown element '${sk.element}'`);
    for (const k of ['name', 'text'] as const) {
      if (sk[k] !== undefined && typeof sk[k] !== 'string') errs.push(`${w}.${k}: not a text`);
    }
    if (sk.heat !== undefined && !Number.isInteger(sk.heat)) errs.push(`${w}.heat: not a whole number`);
    for (const k of ['breaks', 'hits', 'counter', 'drain'] as const) {
      if (sk[k] !== undefined && !isCount(sk[k])) errs.push(`${w}.${k}: not a number 0 or more`);
    }
  }
  for (const a of Object.values(p.augments)) {
    checkMods(`augments.${a.id}.mods`, a.mods);
    if (!isStrList(a.tags)) errs.push(`augments.${a.id}.tags: not a list of strings`);
    if (!RARITIES.includes(a.rarity)) errs.push(`augments.${a.id}.rarity: unknown rarity '${a.rarity}'`);
    const n = Object.keys(a.mods ?? {}).length + Object.keys(a.perks ?? {}).length;
    if (n > PACK_LIMITS.augmentStats) errs.push(`augments.${a.id}: ${n} effects (mods and perks), at most ${PACK_LIMITS.augmentStats}`);
    checkPerks(`augments.${a.id}.perks`, a.perks);
  }
  for (const ch of Object.values(p.characters)) {
    if (ch.aka !== undefined && !(Array.isArray(ch.aka) && ch.aka.every((a) => typeof a === 'string'))) {
      errs.push(`characters.${ch.id}.aka: not a list of strings`);
    }
    checkBase(`characters.${ch.id}`, ch.base);
    checkConds(`characters.${ch.id}.joins`, ch.joins ?? []);
    for (const s of ch.skills) need(`characters.${ch.id}.skills`, 'skill', s, p.skills);
    // The ultimate is a skill of its own (its kind's target rules are checked with every skill above).
    if (ch.ultimate !== undefined) {
      need(`characters.${ch.id}.ultimate`, 'skill', ch.ultimate, p.skills);
      if (ch.skills.includes(ch.ultimate)) errs.push(`characters.${ch.id}.ultimate: '${ch.ultimate}' is also in skills`);
    }
    // What the party screen prints and the battle reads one by one: a list of whole entries, or none.
    for (const k of ['learns', 'traits'] as const) {
      if (ch[k] !== undefined && !Array.isArray(ch[k])) errs.push(`characters.${ch.id}.${k}: not a list`);
    }
    for (const l of listOf(ch.learns)) {
      need(`characters.${ch.id}.learns`, 'skill', l.skill, p.skills);
      if (ch.skills.includes(l.skill) || l.skill === ch.ultimate) errs.push(`characters.${ch.id}.learns: '${l.skill}' is already his`);
    }
    const known = ch.skills.length + listOf(ch.learns).length;
    if (known > PACK_LIMITS.skills) errs.push(`characters.${ch.id}.skills: ${known} skills, at most ${PACK_LIMITS.skills}`);
    listOf(ch.traits).forEach((t, i) => {
      for (const k of ['id', 'name', 'text'] as const) {
        if (typeof t[k] !== 'string' || t[k] === '') errs.push(`characters.${ch.id}.traits.${i}.${k}: not a text`);
      }
      checkPerks(`characters.${ch.id}.traits.${t.id}.perks`, t.perks);
      for (const [k, v] of Object.entries(t.resist ?? {})) {
        if (!ELEMENTS.includes(k)) errs.push(`characters.${ch.id}.traits.${t.id}.resist: unknown element '${k}'`);
        else if (!isNum(v)) errs.push(`characters.${ch.id}.traits.${t.id}.resist: '${k}' is not a number`);
      }
    });
    for (const o of ch.outfits) checkConds(`characters.${ch.id}.outfits`, o.requires);
  }
  for (const e of Object.values(p.enemies)) {
    checkBase(`enemies.${e.id}`, e.base);
    if (e.pattern.length === 0) errs.push(`enemies.${e.id}.pattern: empty`);
    for (const s of e.pattern) need(`enemies.${e.id}.pattern`, 'skill', s, p.skills);
    for (const t of e.weak ?? []) if (!ATTACK_TYPES.includes(t)) errs.push(`enemies.${e.id}.weak: unknown attack type '${t}'`);
    if (e.posture !== undefined && !(Number.isInteger(e.posture) && e.posture >= 0)) errs.push(`enemies.${e.id}.posture: not a whole number 0 or more`);
    if (e.rage) {
      if (!isNum(e.rage.at) || e.rage.at <= 0 || e.rage.at >= 1) errs.push(`enemies.${e.id}.rage.at: not between 0 and 1`);
      if (e.rage.pattern.length === 0) errs.push(`enemies.${e.id}.rage.pattern: empty`);
      for (const s of e.rage.pattern) need(`enemies.${e.id}.rage.pattern`, 'skill', s, p.skills);
    }
  }
  for (const r of Object.values(p.runs)) {
    if (r.battles.length === 0) errs.push(`runs.${r.id}.battles: empty`);
    r.battles.forEach((b, i) => {
      if (b.length === 0) errs.push(`runs.${r.id}.battles: battle ${i} has no enemy`);
      if (b.length > PACK_LIMITS.enemies) errs.push(`runs.${r.id}.battles: battle ${i} has ${b.length} enemies, at most ${PACK_LIMITS.enemies}`);
      for (const e of b) need(`runs.${r.id}.battles`, 'enemy', e, p.enemies);
    });
    const n = r.augmentChoices;
    if (!Number.isInteger(n) || n < 0 || n > PACK_LIMITS.augmentChoices) errs.push(`runs.${r.id}.augmentChoices: out of range ${n}`);
    for (const k of ['exp', 'currency'] as const) {
      if (!isCount((r.rewards as Partial<typeof r.rewards> | undefined)?.[k])) errs.push(`runs.${r.id}.rewards.${k}: not a number 0 or more`);
    }
    if (r.next) need(`runs.${r.id}.next`, 'scene', r.next.scene, p.scenes);
    // A 전담 의뢰 (통합 14) is his: he has to go out on it, so the party screen fixes him.
    if (r.commission !== undefined) {
      const who: unknown = r.commission;
      if (typeof who !== 'string') errs.push(`runs.${r.id}.commission: not a character id`);
      else if (!Object.hasOwn(p.characters, who)) unknown(`runs.${r.id}.commission`, 'character', who);
      else if (!(Array.isArray(r.fixed) && r.fixed.includes(who))) errs.push(`runs.${r.id}.commission: '${who}' is not in its fixed`);
    }
    // The party screen plays it as a story before the run (story.ts runIntro): an adult scene there
    // would open past its own conditions. Its end goes straight into the run, so a 히트 it adds could
    // overheat a member there (a fixed one stops the run; another drops out of the party unseen).
    if (r.intro) {
      const id = r.intro.scene;
      if (!Object.hasOwn(p.scenes, id)) unknown(`runs.${r.id}.intro`, 'scene', id);
      else if (p.scenes[id].kind !== 'story') errs.push(`runs.${r.id}.intro: scene '${id}' is not a story scene`);
      else if (heatEntries(p.scenes[id].onComplete.heat).some((h) => isObj(h) && isNum(h.delta) && h.delta > 0)) {
        errs.push(`runs.${r.id}.intro: its scene raises 히트, which can stop the sortie it leads into`);
      }
    }
  }
  // Review I-1: every number below is added into the save; a "2" there makes the next launch
  // unable to read the save (G-04), so the player would start over.
  for (const u of p.upgrades) {
    const w = `upgrades.${u.stat}`;
    if (!STAT_KEYS.includes(u.stat)) errs.push(`${w}.stat: unknown stat '${u.stat}'`);
    if (!isNum(u.perLevel)) errs.push(`${w}.perLevel: not a number`);
    if (!isCount(u.costBase)) errs.push(`${w}.costBase: not a number 0 or more`);
    if (!isCount(u.costGrowth)) errs.push(`${w}.costGrowth: not a number 0 or more`);
    if (!(Number.isInteger(u.maxLevel) && u.maxLevel >= 0)) errs.push(`${w}.maxLevel: not a whole number 0 or more`);
  }
  for (const s of Object.values(p.scenes)) {
    const w = `scenes.${s.id}`;
    need(`${w}.script`, 'script', s.script, p.scripts);
    if (s.char !== undefined) need(`${w}.char`, 'character', s.char, p.characters);
    const { statBonus, affection, heat } = s.onComplete;
    if (statBonus) {
      need(`${w}.onComplete.statBonus`, 'character', statBonus.char, p.characters);
      checkMods(`${w}.onComplete.statBonus.mods`, statBonus.mods);
    }
    if (affection) {
      need(`${w}.onComplete.affection`, 'character', affection.char, p.characters);
      if (!isNum(affection.delta)) errs.push(`${w}.onComplete.affection.delta: not a number`);
    }
    // 히트 goes into the save (Progress.fatigue) and onto the screen: a known character and a whole
    // number, for the one change or for each of a list (onComplete.heat[1].delta).
    heatEntries(heat).forEach((h, i) => {
      const at = Array.isArray(heat) ? `${w}.onComplete.heat[${i}]` : `${w}.onComplete.heat`;
      if (!isObj(h) || typeof h.char !== 'string') return void errs.push(`${at}: not a character and a whole number`);
      need(at, 'character', h.char, p.characters);
      if (!Number.isInteger(h.delta)) errs.push(`${at}.delta: not a whole number`);
    });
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
      else if (!NODE_TYPES.includes(n.type)) errs.push(`${w}: unknown node type '${String(n.type)}'`);
      checkConds(w, n.requires);
    }
    checkConds(`chapters.${c.id}.nextRequires`, c.nextRequires);
  }
  // 고정 출격 and the episodes (통합 할 일 8).
  errs.push(...fixedAndEpisodeProblems(p));
  // A run's rematch (통합 할 일 7, core/rematch.ts): an old APK ignores the field and sends the run out again.
  errs.push(...rematchProblems(p));
  // A title is printed on screen as text (labels.ts sceneTitle): a number or a list there would not be.
  for (const [id, v] of Object.entries(p.scriptTitles ?? {})) {
    if (typeof v !== 'string') errs.push(`scriptTitles.${id}: not text`);
  }
  // scriptTeasers is not checked: a teaser that is not text only leaves its locked card without one
  // (GalleryScene reads text alone), and a bad teaser must never cost a phone the whole pack.
  for (const [id, lines] of Object.entries(p.scripts)) {
    // P-01: a line the story screen cannot draw, or a loop with no way out, would stop a scene.
    if (!Array.isArray(lines) || lines.length === 0) {
      errs.push(`scripts.${id}: no lines`);
      continue;
    }
    const before = errs.length;
    lines.forEach((l: unknown, i) => {
      const bad = (field: string, what: string) => errs.push(`scripts.${id}.${field}: line ${i} ${what}`);
      if (!isObj(l)) return bad('line', 'is not an object');
      if (typeof l.text !== 'string') bad('text', 'is not text');
      for (const k of ['speaker', 'bg', 'cg', 'direction'] as const) {
        // null for a background or a CG is drawn as none (stageAt), as before these checks.
        if (l[k] !== undefined && typeof l[k] !== 'string' && !(l[k] === null && (k === 'bg' || k === 'cg'))) bad(k, 'is not text');
      }
      if (l.end !== undefined && typeof l.end !== 'boolean') bad('end', 'is not true or false');
      if (l.portrait !== undefined && !(Array.isArray(l.portrait) && l.portrait.every(isPlaced))) {
        bad('portrait', 'is not a list of placed characters');
      }
      // P-05: the stage walks `exit` as a list; a number, an object or a lone string would stop the scene.
      if (l.exit !== undefined && !(isStrList(l.exit) && l.exit.every((x) => x === '*' || x in p.characters))) {
        bad('exit', 'is not a list of characters (or * for everyone)');
      }
      if (l.choice === undefined) return;
      if (!Array.isArray(l.choice)) return bad('choice', 'is not a list');
      if (!l.choice.every((c) => isObj(c) && typeof c.text === 'string')) bad('choice.text', 'is not text');
      if (!l.choice.every((c) => !isObj(c) || c.set === undefined || isStrList(c.set))) bad('choice.set', 'is not a list of flags');
      if (!l.choice.every((c) => !isObj(c) || c.affection === undefined || isAffection(c.affection))) {
        bad('choice.affection', 'is not a character and a number');
      }
    });
    if (errs.length > before) continue; // the shape is wrong: the checks below would read it wrongly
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
    if (errs.length > before) continue; // a jump out of range: where it leads is already reported
    const trapped = trappedLine(lines);
    if (trapped !== null) errs.push(`scripts.${id}: line ${trapped} never reaches an end`);
  }
  return errs;
}
