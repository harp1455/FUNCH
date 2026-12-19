import type { Condition, StatBlock } from './types';
import type { Progress } from './progress';

/**
 * Evaluates all conditions against progress. `statsOf` supplies a character's
 * effective stats. `missing` lists the unmet conditions in input order.
 */
export function evaluate(
  conds: Condition[],
  p: Progress,
  statsOf: (char: string) => StatBlock,
): { ok: boolean; missing: Condition[] } {
  const met = (c: Condition): boolean => {
    switch (c.kind) {
      case 'quest': return p.questsDone.includes(c.id);
      case 'flag': return p.flags.includes(c.id);
      case 'sceneSeen': return p.seenScenes.includes(c.id);
      case 'affection': return (p.affection[c.char] ?? 0) >= c.gte;
      case 'stat': return statsOf(c.char)[c.stat] >= c.gte;
    }
  };
  const missing = conds.filter((c) => !met(c));
  return { ok: missing.length === 0, missing };
}
