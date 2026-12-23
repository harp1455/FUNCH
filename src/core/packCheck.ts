// How a pack's conditions are checked, shared by validatePack (content.ts) and the season events'
// checks (events.ts eventProblems), so both judge a condition the same way. Pure and free of the
// md scripts, like packMerge.ts, so the events' checks stay bundleable without content.ts.
import { STAT_KEYS } from './stats';
import type { Condition, ContentPack } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
/** A finite number (a string "2" or JSON's 1e400 is not one). */
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStat = (v: unknown): boolean => (STAT_KEYS as readonly unknown[]).includes(v);

/**
 * A checker for conditions against pack `p`: a quest must be completed by some run, a flag set by
 * some scene's onComplete or some script choice, a character, scene and stat must exist, and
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
    for (const c of conds) {
      switch (c.kind) {
        case 'quest': if (!quests.has(c.id)) unknown('quest', c.id); break;
        case 'stat': case 'affection':
          need('character', c.char, p.characters);
          if (!isNum(c.gte)) errs.push(`${where}: '${c.kind}' gte is not a number`);
          if (c.kind === 'stat' && !isStat(c.stat)) errs.push(`${where}: unknown stat '${c.stat}'`);
          break;
        case 'flag': if (!flags.has(c.id)) unknown('flag', c.id); break;
        case 'sceneSeen': need('scene', c.id, p.scenes); break;
        default: errs.push(`${where}: unknown condition '${(c as { kind: unknown }).kind}'`);
      }
    }
    return errs;
  };
}
