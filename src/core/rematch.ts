// 무진과 다시 싸우는 문제 (critique 30, spec docs/superpowers/specs/2026-12-26-chapter-advance-design.md
// §6): a run whose quest is done can name another run that goes out in its place from then on
// (RunDef `rematch`), so 재개발 구역, played again once 무진 has joined, is no longer a fight with
// 폭주한 무진 but 재개발 구역 정리 (boss 거대 염 덩어리). The lobby side asks huntRunId wherever a hunt
// is started or shown; the party screen then holds the swapped id, so the result screen's 다시 토벌
// keeps it. Pure: no Phaser.
import type { Progress } from './progress';
import type { ContentPack } from './types';

/**
 * The run that goes out for run `runId`: its `rematch` once the run's `completesQuest` is done in
 * `p` and the pack has that run, else `runId` itself (no rematch, the quest not done yet, a run
 * with no quest, an unknown run, or a rematch the pack lacks). One step only: a rematch never has
 * one of its own (rematchProblems).
 * @example
 * huntRunId(pack, { questsDone: [] }, 'ch1_mujin')              // 'ch1_mujin' (the first fight)
 * huntRunId(pack, { questsDone: ['q_ch1_mujin'] }, 'ch1_mujin') // 'ch1_mujin_rematch'
 */
export function huntRunId(pack: Pick<ContentPack, 'runs'>, p: Pick<Progress, 'questsDone'>, runId: string): string {
  const run = Object.hasOwn(pack.runs, runId) ? pack.runs[runId] : undefined;
  const next = run?.rematch, quest = run?.completesQuest;
  if (typeof next !== 'string' || quest === undefined || !p.questsDone.includes(quest)) return runId;
  return Object.hasOwn(pack.runs, next) ? next : runId;
}

/**
 * The problems of the pack's run rematches (content.ts validatePack adds them): a `rematch` is the
 * id of a run of the pack, on a run that has a `completesQuest` (without one it would never be
 * swapped, huntRunId), and that run has no `rematch`, `next`, `intro` or `completesQuest` of
 * its own (it is the same place fought again: it neither chains on, plays a story first, nor
 * completes a quest a second time). Messages are `runs.<id>.rematch: <problem>`, in pack order.
 * @example rematchProblems(pack) // [] for a valid pack
 */
export function rematchProblems(p: Pick<ContentPack, 'runs'>): string[] {
  const errs: string[] = [];
  for (const r of Object.values(p.runs)) {
    const ref = (r as { rematch?: unknown }).rematch, w = `runs.${r.id}.rematch`;
    if (ref === undefined) continue;
    if (typeof ref !== 'string') { errs.push(`${w}: not text`); continue; }
    if (!Object.hasOwn(p.runs, ref)) { errs.push(`${w}: unknown run '${ref}'`); continue; }
    if (r.completesQuest === undefined) errs.push(`${w}: the run completes no quest, so '${ref}' never goes out`);
    const target = p.runs[ref];
    for (const k of ['rematch', 'next', 'intro', 'completesQuest'] as const) {
      if (target[k] !== undefined) errs.push(`${w}: run '${ref}' has its own ${k}`);
    }
  }
  return errs;
}
