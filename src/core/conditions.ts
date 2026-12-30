import type { Condition, StatBlock } from './types';
import type { Progress } from './progress';
import { huntRecord } from './records';
import { levelOf } from './growth';

/**
 * True when progress meets one condition. `statsOf` supplies a character's effective stats.
 * The one place a condition is judged: evaluate() and the UI's describeCondition() both use it,
 * so a locked node's state and its missing-condition lines can never disagree.
 * @example conditionMet({ kind: 'affection', char: 'kai', gte: 10 }, progress, statsOf)
 */
export function conditionMet(
  c: Condition,
  p: Progress,
  statsOf: (char: string) => StatBlock,
): boolean {
  switch (c.kind) {
    case 'quest': return p.questsDone.includes(c.id);
    case 'flag': return p.flags.includes(c.id);
    case 'sceneSeen': return p.seenScenes.includes(c.id);
    case 'affection': return (p.affection[c.char] ?? 0) >= c.gte;
    case 'stat': return statsOf(c.char)[c.stat] >= c.gte;
    case 'level': return levelOf(p, c.char) >= c.gte;
    case 'clear': return huntRecord(p, c.run).clears >= c.gte;
    case 'medal': return huntRecord(p, c.run).medals.length >= c.gte;
  }
}

/**
 * Evaluates all conditions against progress. `statsOf` supplies a character's
 * effective stats. `missing` lists the unmet conditions in input order.
 */
export function evaluate(
  conds: Condition[],
  p: Progress,
  statsOf: (char: string) => StatBlock,
): { ok: boolean; missing: Condition[] } {
  const missing = conds.filter((c) => !conditionMet(c, p, statsOf));
  return { ok: missing.length === 0, missing };
}

/**
 * `conds` with a condition that repeats an earlier one left out (critique 39: a chapter node and
 * its scene asking the same thing showed it twice, as "…완료 외 1개").
 */
export function onceEach(conds: readonly Condition[]): Condition[] {
  const seen = new Set<string>();
  return conds.filter((c) => {
    const key = JSON.stringify(c, Object.keys(c).sort());
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
