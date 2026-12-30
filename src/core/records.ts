// What the save's hunt records say (progress.ts HuntRecord; 통합 할 일 15, spec
// 2026-12-30-hunt-records-design): how often a hunt was won, its fewest rounds and the medals ever
// earned on it, read leniently, and the words the screens show for them. Pure: no Phaser.
import type { Progress } from './progress';

/** A hunt's record as read (huntRecord): wins, fewest rounds (null before a counted win) and medals ever earned. */
export type HuntView = { clears: number; best: number | null; medals: string[] };

/**
 * Hunt `runId`'s wins, best rounds and medals from the save, read leniently: a key of the wrong
 * type (a later build's, or a broken one) counts as absent, as does a medal that is not text; a
 * medal listed twice counts once. Nothing for a hunt with no record.
 * @example huntRecord(p, 'ch1_hunt1') // { clears: 2, best: 7, medals: ['safe', 'swift'] }
 */
export function huntRecord(p: Pick<Progress, 'hunts'>, runId: string): HuntView {
  const r: unknown = p.hunts && Object.hasOwn(p.hunts, runId) ? p.hunts[runId] : undefined;
  const o = typeof r === 'object' && r !== null && !Array.isArray(r) ? (r as Record<string, unknown>) : {};
  const whole = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;
  return {
    clears: whole(o.clears) ? o.clears : 0,
    best: whole(o.best) ? o.best : null,
    medals: Array.isArray(o.medals) ? [...new Set(o.medals.filter((m): m is string => typeof m === 'string'))] : [],
  };
}

/**
 * A hunt's record in words, as the result screen and the story list show it: its wins and, once
 * a counted win set one, its fewest rounds; null before its first win.
 * @example recordText({ clears: 3, best: 9, medals: [] }) // '클리어 3회 · 최고 9라운드'
 */
export function recordText(v: HuntView): string | null {
  if (v.clears === 0) return null;
  return v.best === null ? `클리어 ${v.clears}회` : `클리어 ${v.clears}회 · 최고 ${v.best}라운드`;
}
