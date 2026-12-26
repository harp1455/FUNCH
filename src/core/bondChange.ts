// How a change of progress moved a companion toward his next 결속 장면 (통합 할 일 5): the member a
// won run took furthest (the result's 다음 결속 block), what one 강화 does to his scenes (the line in
// the upgrade popup), and which of his stats his next scene still asks for (the party screen marks
// those rows). Built on bond.ts nextBond / bondsOpened. Pure: no Phaser.
import { bondsOpened, nextBond, statsFor, type BondGoal } from './bond';
import { formatCondition } from './labels';
import type { Progress } from './progress';
import type { ContentPack, StatBlock } from './types';

/** How far a member got toward his next 결속 장면 over a change (a run). */
export type BondRise = {
  /** The member. */
  char: string;
  /** SceneDef id and display title of his next scene (labels.ts sceneTitle). */
  sceneId: string;
  title: string;
  /** BondGoal.ratio before and after the change, 0..1; `after` is greater. */
  before: number;
  after: number;
  /** How many of its conditions are met after the change, of how many. */
  met: number;
  total: number;
  /** His first condition still unmet after the change, as one line (formatCondition), or null. */
  next: string | null;
};

/**
 * Of `party`, the member whose next 결속 장면 went forward the most from `before` to `after` (two
 * progresses of the same pack at `now`): the same scene before and after, its ratio higher. A scene
 * in `skip` (the result's unlock card names it already) is left out; a tie goes to party order.
 * Null when nobody's went forward.
 * @example bondRise(pack, before, after, rs.party, ctx.clock.now(), new Set(unlocked.map(e => e.id)))?.char // 'ijun'
 */
export function bondRise(
  pack: ContentPack, before: Progress, after: Progress, party: readonly string[], now: number, skip: ReadonlySet<string> = new Set(),
): BondRise | null {
  const statsBefore = statsFor(pack, before), statsAfter = statsFor(pack, after);
  let best: BondRise | null = null;
  for (const char of party) {
    const b = nextBond(pack, before, statsBefore, char, now), a = nextBond(pack, after, statsAfter, char, now);
    if (!a || !b || a.sceneId !== b.sceneId || skip.has(a.sceneId)) continue;
    const rise = a.ratio - b.ratio;
    if (rise <= 1e-9 || (best && rise <= best.after - best.before + 1e-9)) continue;
    const unmet = a.conditions.find((c) => !c.met);
    best = { char, sceneId: a.sceneId, title: a.title, before: b.ratio, after: a.ratio, met: a.met, total: a.total, next: unmet ? formatCondition(unmet) : null };
  }
  return best;
}

/**
 * What one 강화 does to a companion's 결속 장면s: it opens one (`opens`), or it meets one condition of
 * his next scene (`meets`, with that condition as one line).
 */
export type UpgradeBond =
  | { kind: 'opens'; sceneId: string; title: string }
  | { kind: 'meets'; sceneId: string; title: string; condition: string };

/**
 * What going from `before` to `after` (the progress the 강화 would make, core/stats.ts buyUpgrade)
 * does to `char`'s 결속 장면s at `now`: `opens` when it opens one (bondsOpened, the first in gallery
 * order), else `meets` when it meets a condition of his next scene that `before` did not (the first
 * in data order), else null.
 * @example upgradeBond(pack, ctx.progress, next, 'ijun', ctx.clock.now())
 *          // { kind: 'meets', sceneId: 'ijun_adult_1', title: '백이준 · 1단계', condition: '백이준 공격력 23 이상' }
 */
export function upgradeBond(pack: ContentPack, before: Progress, after: Progress, char: string, now: number): UpgradeBond | null {
  const opened = bondsOpened(pack, before, after, now, char)[0];
  if (opened) return { kind: 'opens', sceneId: opened.id, title: opened.title };
  const b = nextBond(pack, before, statsFor(pack, before), char, now), a = nextBond(pack, after, statsFor(pack, after), char, now);
  if (!a || !b || a.sceneId !== b.sceneId) return null;
  const i = a.conditions.findIndex((c, k) => c.met && !b.conditions[k]?.met);
  return i < 0 ? null : { kind: 'meets', sceneId: a.sceneId, title: a.title, condition: formatCondition(a.conditions[i]) };
}

/** One stat a companion's next 결속 장면 still asks of him, and the value it asks ("23", "10%"). */
export type StatAsk = { stat: keyof StatBlock; target: string };

/**
 * The stats of `char` that the unmet stat conditions of his next scene `goal` (nextBond) ask for,
 * in data order; [] when it asks none (or `goal` is null).
 * @example statsAsked(pack, nextBond(pack, p, statsFor(pack, p), 'ijun', now), 'ijun') // [{ stat: 'atk', target: '23' }]
 */
export function statsAsked(pack: ContentPack, goal: BondGoal | null, char: string): StatAsk[] {
  const scene = goal ? pack.scenes[goal.sceneId] : undefined;
  if (!goal || !scene) return [];
  const out: StatAsk[] = [];
  scene.requires.forEach((c, i) => {
    const view = goal.conditions[i];
    if (c.kind === 'stat' && c.char === char && view && !view.met) out.push({ stat: c.stat, target: view.progress?.target ?? String(c.gte) });
  });
  return out;
}
