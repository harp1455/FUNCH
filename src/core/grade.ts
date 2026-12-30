// The three medals of a won run (spec 2026-12-22-battle-break §7): 무사 귀환 (nobody fell),
// 속전속결 (won within the run's par rounds) and 총공세 (전원 협공 called often enough). They pay a
// little more currency and say what to try next time. The hunt's record keeps the ones ever earned
// (progress.ts HuntRecord.medals, filled by finishRun: 통합 할 일 15). Pure: no Phaser.
import type { BattleState } from './battle';
import type { RunState } from './run';
import { defaultTuning, type Tuning } from './tuning';
import type { ContentPack, RunDef } from './types';

/** What a run's battles counted up. */
export type RunTally = { rounds: number; fallen: number; rallies: number; breaks: number; blocks: number };

/** One battle's tally (addTally sums a run's). */
export function battleTally(s: Pick<BattleState, 'round' | 'log' | 'units'>): RunTally {
  const count = (t: BattleState['log'][number]['t']): number => s.log.filter((e) => e.t === t).length;
  const allies = new Set(s.units.filter((u) => u.side === 'ally').map((u) => u.uid));
  return {
    rounds: s.round,
    fallen: s.log.filter((e) => e.t === 'defeat' && allies.has(e.src)).length,
    rallies: count('rally'),
    breaks: count('break'),
    blocks: count('block'),
  };
}

/** Two tallies summed; a missing one counts as nothing. */
export function addTally(a: RunTally | undefined, b: RunTally): RunTally {
  if (!a) return { ...b };
  return {
    rounds: a.rounds + b.rounds, fallen: a.fallen + b.fallen, rallies: a.rallies + b.rallies,
    breaks: a.breaks + b.breaks, blocks: a.blocks + b.blocks,
  };
}

/** A medal: whether the run earned it, and what it asks. */
export type Medal = { id: 'safe' | 'swift' | 'rally'; name: string; text: string; earned: boolean };

/** The medals in the order a run lists them (medalsOf), the order a hunt's record keeps them in. */
export const MEDAL_ORDER: readonly Medal['id'][] = ['safe', 'swift', 'rally'];

/** Each medal's name, as medalsOf and the 소탕 popup (scenes/SweepPopup.ts) write it. */
export const MEDAL_NAMES: Readonly<Record<Medal['id'], string>> = { safe: '무사 귀환', swift: '속전속결', rally: '총공세' };

/**
 * The medals of record `had` together with `earned`, each once, in MEDAL_ORDER; an id this build
 * does not know (a later build's) stays, after them, in the order it had.
 * @example mergeMedals(['rally'], ['safe']) // ['safe', 'rally']
 */
export function mergeMedals(had: readonly string[], earned: readonly string[]): string[] {
  const all = new Set([...had, ...earned]);
  const known: readonly string[] = MEDAL_ORDER;
  return [...MEDAL_ORDER.filter((id) => all.has(id)), ...[...all].filter((id) => !known.includes(id))];
}

/**
 * The medals run `run` has, in MEDAL_ORDER: 속전속결 only when its data has a par.
 * @example medalIds(pack.runs.ch1_hunt1) // ['safe', 'swift', 'rally']
 */
export function medalIds(run: Pick<RunDef, 'par'>): Medal['id'][] {
  return MEDAL_ORDER.filter((id) => id !== 'swift' || run.par !== undefined);
}

/**
 * The run's medals. A run that was not won earns none; one whose data has no par has no 속전속결.
 * @example medalsOf(rs, pack, tuning).filter((m) => m.earned).length
 */
export function medalsOf(rs: RunState, pack: ContentPack, tuning: Pick<Tuning, 'medalRallies'> = defaultTuning): Medal[] {
  const { par } = pack.runs[rs.runId];
  const t = rs.tally;
  const won = rs.status === 'won' && t !== undefined;
  const out: Medal[] = [{ id: 'safe', name: MEDAL_NAMES.safe, text: '아무도 쓰러지지 않고 승리', earned: won && t.fallen === 0 }];
  if (par !== undefined) out.push({ id: 'swift', name: MEDAL_NAMES.swift, text: `모두 합쳐 ${par}라운드 안에 승리`, earned: won && t.rounds <= par });
  out.push({ id: 'rally', name: MEDAL_NAMES.rally, text: `전원 협공 ${tuning.medalRallies}번 이상`, earned: won && t.rallies >= tuning.medalRallies });
  return out;
}

/** A medal while the run is on: how it stands in a few words, and whether it is already met or lost. */
export type MedalGoal = { id: Medal['id']; name: string; note: string; state: 'open' | 'met' | 'missed' };

/**
 * The run's medals as goals, for the hub between battles: what is left of each.
 * @example medalGoals(rs, pack, tuning)[1] // { id: 'swift', name: '속전속결', note: '3 / 8라운드', state: 'open' }
 */
export function medalGoals(rs: RunState, pack: ContentPack, tuning: Pick<Tuning, 'medalRallies'> = defaultTuning): MedalGoal[] {
  const t = rs.tally ?? { rounds: 0, fallen: 0, rallies: 0 }, { par } = pack.runs[rs.runId];
  return medalsOf(rs, pack, tuning).map(({ id, name }): MedalGoal => {
    if (id === 'safe') return { id, name, note: t.fallen > 0 ? `${t.fallen}번 쓰러짐` : '모두 무사', state: t.fallen > 0 ? 'missed' : 'open' };
    if (id === 'swift') return { id, name, note: `${t.rounds} / ${par}라운드`, state: t.rounds > (par ?? 0) ? 'missed' : 'open' };
    return { id, name, note: `협공 ${t.rallies} / ${tuning.medalRallies}`, state: t.rallies >= tuning.medalRallies ? 'met' : 'open' };
  });
}

/** The currency a won run pays with its medals: the reward plus `medalBonus` of it per medal. */
export function currencyWithMedals(rs: RunState, pack: ContentPack, tuning: Pick<Tuning, 'medalRallies' | 'medalBonus'> = defaultTuning): number {
  const base = pack.runs[rs.runId].rewards.currency;
  return base + Math.floor(base * tuning.medalBonus * medalsOf(rs, pack, tuning).filter((m) => m.earned).length);
}
