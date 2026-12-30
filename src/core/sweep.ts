// 소탕 (통합 할 일 15의 2; spec 2026-12-30-sweep-design): a hunt whose record holds every one of its
// medals can be ended without its battles. It pays the run's exp and its base currency (no medal
// share) and leaves battles × fatigueBattle 히트 on each member, but no affection and no 케어 기회
// (core/run.ts finishRun reads RunState.sweep). The 히트 is its price: a member it overheats must be
// calmed (과열 진정), which pays its usual affection. Its record counts the clear; the best rounds
// and the medals stay as they were.
import type { ContentPack } from './types';
import type { Progress } from './progress';
import { medalIds, type Medal } from './grade';
import { huntRecord } from './records';
import type { RunState } from './run';
import { defaultTuning, type Tuning } from './tuning';

/** One of a run's medals as the sweep sees it: whether the hunt's record holds it. */
export type SweepMedal = { id: Medal['id']; has: boolean };

/**
 * The run's medals (core/grade.ts medalIds, in medal order) and whether the record of hunt `runId`
 * in `p` holds each.
 * @example sweepMedals(p, pack, 'ch1_hunt1') // [{ id: 'safe', has: true }, { id: 'swift', has: false }, { id: 'rally', has: true }]
 */
export function sweepMedals(p: Pick<Progress, 'hunts'>, pack: Pick<ContentPack, 'runs'>, runId: string): SweepMedal[] {
  const run = pack.runs[runId];
  if (!run) return [];
  const had = huntRecord(p, runId).medals;
  return medalIds(run).map((id) => ({ id, has: had.includes(id) }));
}

/**
 * True when hunt `runId` can be swept in `p`: the pack has it and its record holds every one of its
 * medals (won over several runs or in one).
 * @example canSweep(p, pack, 'ch1_hunt1') // false until 무사 귀환, 속전속결 and 총공세 were each earned once
 */
export function canSweep(p: Pick<Progress, 'hunts'>, pack: Pick<ContentPack, 'runs'>, runId: string): boolean {
  const medals = sweepMedals(p, pack, runId);
  return medals.length > 0 && medals.every((m) => m.has);
}

/** What one sweep of a run pays each member (exp, 히트) and the wallet (currency). */
export type SweepPay = { exp: number; currency: number; heat: number };

/**
 * What a sweep of run `runId` pays: its exp to each member, its base currency, and battles ×
 * `tuning.fatigueBattle` 히트 on each member (before the overheat cap).
 * @example sweepPay(pack, 'ch1_hunt1', tuning) // { exp: 60, currency: 100, heat: 24 }
 * @throws Error on an unknown run.
 */
export function sweepPay(pack: Pick<ContentPack, 'runs'>, runId: string, tuning: Pick<Tuning, 'fatigueBattle'> = defaultTuning): SweepPay {
  const run = pack.runs[runId];
  if (!run) throw new Error(`unknown run: ${runId}`);
  return { exp: run.rewards.exp, currency: run.rewards.currency, heat: run.battles.length * tuning.fatigueBattle };
}

/**
 * Run `runId` swept by `party`: already won at its last battle, every battle counted as fought, no
 * augment and no tally (so it earns no medal and its record keeps its best), sweepPay's 히트 on each
 * member, and `sweep` set so finishRun pays no affection and refills no 케어 기회. Settle it with
 * core/run.ts finishRun, as any finished run.
 * @example finishRun(sweepRun('ch1_hunt1', ['taeho', 'ijun'], pack, tuning), p, pack, tuning)
 * @throws Error on an unknown run or character, or a party size outside 1..`tuning.partyMax`.
 */
export function sweepRun(
  runId: string, party: readonly string[], pack: Pick<ContentPack, 'runs' | 'characters'>,
  tuning: Pick<Tuning, 'fatigueBattle' | 'partyMax'> = defaultTuning,
): RunState {
  const run = pack.runs[runId];
  if (!run) throw new Error(`unknown run: ${runId}`);
  if (party.length < 1 || party.length > tuning.partyMax) throw new Error(`party must be 1-${tuning.partyMax}, got ${party.length}`);
  for (const c of party) if (!pack.characters[c]) throw new Error(`unknown character: ${c}`);
  const { heat } = sweepPay(pack, runId, tuning);
  return {
    runId, index: run.battles.length - 1, augments: [], mods: {}, offer: [], party: [...party], partyHp: {}, partyUlt: {},
    fatigue: Object.fromEntries(party.map((c) => [c, heat])), fought: run.battles.length, sweep: true, status: 'won',
  };
}
