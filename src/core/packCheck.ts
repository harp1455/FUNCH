// How a pack's conditions are checked, shared by validatePack (content.ts) and the season events'
// checks (events.ts eventProblems), so both judge a condition the same way. Pure, and like
// packMerge.ts free of content.ts, so events.ts needs nothing that reads the md scripts.
import { STAT_KEYS } from './stats';
import type { Condition, ContentPack } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
/** A finite number (a string "2" or JSON's 1e400 is not one). */
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStat = (v: unknown): boolean => (STAT_KEYS as readonly unknown[]).includes(v);

/**
 * A checker for conditions against pack `p`: a quest must be completed by some run, a flag set by
 * some scene's onComplete or some script choice, a character, run, scene and stat must exist, and
 * `gte` must be a number. Any other kind is reported, because evaluate() would read a kind it does
 * not know as never met: a lock nobody can open. The pack's quests and flags are gathered once,
 * when the checker is made. Messages are `<where>: <problem>`, in condition order.
 * @example const check = conditionChecker(pack); check('characters.ren.joins', pack.characters.ren.joins ?? []);
 */
export function conditionChecker(p: ContentPack): (where: string, conds: readonly Condition[]) => string[] {
  const quests = new Set<string>();
  for (const r of Object.values(p.runs)) if (typeof r.completesQuest === 'string' && r.completesQuest) quests.add(r.completesQuest);
  const flags = new Set<string>();
  for (const s of Object.values(p.scenes)) if (isStrList(s.onComplete.setFlags)) for (const f of s.onComplete.setFlags) flags.add(f);
  for (const lines of Object.values(p.scripts)) {
    if (!Array.isArray(lines)) continue; // validatePack reports it
    for (const l of lines) {
      if (!isObj(l) || !Array.isArray(l.choice)) continue;
      for (const c of l.choice) if (isObj(c) && isStrList(c.set)) for (const f of c.set) flags.add(f);
    }
  }
  return (where, conds) => {
    const errs: string[] = [];
    const unknown = (kind: string, ref: string) => errs.push(`${where}: unknown ${kind} '${ref}'`);
    const need = (kind: string, ref: string, set: Record<string, unknown>) => {
      if (!(ref in set)) unknown(kind, ref);
    };
    const number = (c: { kind: string; gte: unknown }) => {
      if (!isNum(c.gte)) errs.push(`${where}: '${c.kind}' gte is not a number`);
    };
    for (const c of conds) {
      switch (c.kind) {
        case 'quest': if (!quests.has(c.id)) unknown('quest', c.id); break;
        case 'stat': case 'affection': case 'level':
          need('character', c.char, p.characters);
          number(c);
          if (c.kind === 'stat' && !isStat(c.stat)) errs.push(`${where}: unknown stat '${c.stat}'`);
          break;
        // A run, by its own id (a rematch has its own record); an own key only, so 'constructor' is none.
        case 'clear': case 'medal':
          if (typeof c.run !== 'string' || !Object.hasOwn(p.runs, c.run)) unknown('run', String(c.run));
          number(c);
          break;
        case 'flag': if (!flags.has(c.id)) unknown('flag', c.id); break;
        case 'sceneSeen': need('scene', c.id, p.scenes); break;
        default: errs.push(`${where}: unknown condition '${(c as { kind: unknown }).kind}'`);
      }
    }
    return errs;
  };
}

/**
 * The changes of a scene's onComplete.heat as given, in order: the one change, or each of a list
 * (both forms are allowed); [] when it is absent (or null, which the game reads as absent).
 * Unchecked: validatePack checks each entry.
 * @example heatEntries([{ char: 'taeho', delta: 100 }, { char: 'ijun', delta: -100 }]).length // 2
 */
export function heatEntries(heat: unknown): unknown[] {
  return heat === undefined || heat === null ? [] : Array.isArray(heat) ? heat : [heat];
}

/** The most 고정 출격 members a chapter or a run may name (통합 할 일 8: "고정캐릭터 1~3명"). */
export const FIXED_MAX = 3;

/** The episode types a pack may give (core/episodes.ts EPISODE_TYPES; kept here so this file needs no labels). */
const EPISODE_KINDS: readonly string[] = ['story', 'place', 'attack'];

/**
 * What is wrong with the 통합 할 일 8 parts of pack `p` (validatePack adds these to its own): a
 * chapter's or a run's `fixed` must be a list of up to FIXED_MAX characters the pack knows, none
 * twice; an episode's `episode` must name a known type, runs the pack has, a place as text and a
 * cast of known characters, none twice; an
 * attack must name its companion (it waits for his first 결속 장면); an episode raises no stat
 * (정하실 것 9: only the 결속 장면 do); only an episode has an `episode`; no chapter lists an
 * episode as a node (it plays after hunts and in 회상, not from the chapter list); and a scene
 * whose first view releases its character's 히트 (a 결속 장면 or an attack, story.ts releasedBy)
 * adds him none through any change of its onComplete.heat (a negative one is allowed). Messages are
 * `<collection>.<id>.<field>: <problem>`, in pack order.
 * @example fixedAndEpisodeProblems(pack) // [] for a valid pack
 */
export function fixedAndEpisodeProblems(p: ContentPack): string[] {
  const errs: string[] = [];
  const checkFixed = (where: string, fixed: unknown) => {
    if (fixed === undefined) return;
    if (!isStrList(fixed)) return void errs.push(`${where}: not a list of characters`);
    if (fixed.length > FIXED_MAX) errs.push(`${where}: ${fixed.length} characters, at most ${FIXED_MAX}`);
    for (const id of fixed) if (!Object.hasOwn(p.characters, id)) errs.push(`${where}: unknown character '${id}'`);
    if (new Set(fixed).size !== fixed.length) errs.push(`${where}: a character twice`);
  };
  for (const c of Object.values(p.chapters)) {
    checkFixed(`chapters.${c.id}.fixed`, c.fixed);
    for (const n of c.nodes) {
      if (n.type === 'scene' && Object.hasOwn(p.scenes, n.ref) && p.scenes[n.ref].kind === 'episode') {
        errs.push(`chapters.${c.id}.nodes: scene '${n.ref}' is an episode`);
      }
    }
  }
  for (const r of Object.values(p.runs)) checkFixed(`runs.${r.id}.fixed`, r.fixed);
  for (const s of Object.values(p.scenes)) {
    const w = `scenes.${s.id}`, ep = s.episode as unknown;
    // Mirrors story.ts releasedBy (kept apart: this module stays free of the game's rule modules).
    // Every change of a list is checked, each under its own index (onComplete.heat[1]).
    const heat = s.onComplete.heat as unknown;
    const releases = s.char !== undefined && (s.kind === 'adult' || (s.kind === 'episode' && isObj(ep) && ep.type === 'attack'));
    if (releases) {
      heatEntries(heat).forEach((h, i) => {
        if (!isObj(h) || h.char !== s.char || !isNum(h.delta) || h.delta <= 0) return;
        const at = Array.isArray(heat) ? `${w}.onComplete.heat[${i}]` : `${w}.onComplete.heat`;
        errs.push(`${at}: its first view releases '${s.char}', so it adds him no 히트`);
      });
    }
    if (s.kind !== 'episode') {
      if (ep !== undefined) errs.push(`${w}.episode: only an episode scene has one`);
      continue;
    }
    if (s.onComplete.statBonus !== undefined) errs.push(`${w}.onComplete.statBonus: an episode raises no stat`);
    if (ep === undefined) continue;
    if (!isObj(ep)) { errs.push(`${w}.episode: not an object`); continue; }
    if (!EPISODE_KINDS.includes(ep.type as string)) errs.push(`${w}.episode.type: unknown episode type '${String(ep.type)}'`);
    if (ep.runs !== undefined) {
      if (!isStrList(ep.runs)) errs.push(`${w}.episode.runs: not a list of runs`);
      else for (const r of ep.runs) if (!Object.hasOwn(p.runs, r)) errs.push(`${w}.episode.runs: unknown run '${r}'`);
    }
    if (ep.place !== undefined && (typeof ep.place !== 'string' || ep.place === '')) errs.push(`${w}.episode.place: not a place name`);
    if (ep.type === 'attack' && s.char === undefined) errs.push(`${w}.char: an attack names the companion it falls on`);
    if (ep.cast !== undefined) {
      if (!isStrList(ep.cast)) errs.push(`${w}.episode.cast: not a list of characters`);
      else {
        for (const id of ep.cast) if (!Object.hasOwn(p.characters, id)) errs.push(`${w}.episode.cast: unknown character '${id}'`);
        if (new Set(ep.cast).size !== ep.cast.length) errs.push(`${w}.episode.cast: a character twice`);
      }
    }
  }
  return errs;
}
