// 케어, 피로도 and 과열 (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §2-§3).
//   fatigue   every battle leaves 피로도 on each ally who fought it (battleFatigue); a finished run
//             adds the run's total to progress, each character capped at tuning.overheatAt.
//   overheat  at overheatAt a character is 과열 (overheated): he cannot sortie (sortieParty) and the
//             ordinary care actions are closed to him until he is calmed (calmOverheat).
//   care      the care actions of data/care_actions.json, each spending one 케어 기회 (careLeft; a
//             finished run refills it to tuning.careMax): affection up, fatigue up or down.
//   calm      과열 진정 spends no chance: fatigue back to 0, overheatAffection more affection, and the
//             first adult scene of his that is unlocked and not yet seen plays (bondScene; a season
//             scene only while its event is open); when there is none the scene is passed and only
//             the affection changes.
// The story's own 과열 / 폭주 (an episode, e.g. 무진's) is not this gauge: scenes set flags and the
// chapter plays the episode's runs (spec §5). Pure: no Phaser.
import actionsFile from '../../data/care_actions.json';
import type { BattleState } from './battle';
import { chapterNodes } from './chapter';
import { evaluate } from './conditions';
import { seasonShut } from './events';
import type { ConditionView } from './labels';
import { addAffection, type Progress } from './progress';
import type { Tuning } from './tuning';
import type { ContentPack, SceneDef, StatBlock } from './types';

/** One care action (data/care_actions.json). */
export type CareAction = {
  id: string;
  /** The button's label, e.g. "상담". */
  label: string;
  /** What it does, one short line under the label. */
  text: string;
  /** Affection it adds. */
  affection: number;
  /** 피로도 change: negative rests, positive tires (a training session). */
  fatigue: number;
};

/** The care actions in menu order. */
export const CARE_ACTIONS: readonly CareAction[] = actionsFile.actions;

/** A character's 피로도 (0 when the save has no entry). */
export function fatigueOf(p: Progress, char: string): number {
  return p.fatigue[char] ?? 0;
}

/** True when `char` is overheated: his 피로도 has reached tuning.overheatAt. */
export function isOverheated(p: Progress, char: string, tuning: Pick<Tuning, 'overheatAt'>): boolean {
  return fatigueOf(p, char) >= tuning.overheatAt;
}

/** Roster characters the pack knows who are overheated, in roster order. */
export function overheatedIds(p: Progress, pack: ContentPack, tuning: Pick<Tuning, 'overheatAt'>): string[] {
  return p.roster.filter((c) => c in pack.characters && isOverheated(p, c, tuning));
}

/**
 * The 피로도 one battle leaves, by character id: each ally on the field gets fatigueBattle, plus
 * fatigueUlt per ultimate it used, plus fatigueKo when it fell. Enemies get none.
 * @example addRunFatigue(rs, battleFatigue(state, ctx.tuning))
 */
export function battleFatigue(
  s: Pick<BattleState, 'units' | 'log'>, tuning: Pick<Tuning, 'fatigueBattle' | 'fatigueUlt' | 'fatigueKo'>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of s.units) {
    if (u.side !== 'ally') continue;
    const ults = s.log.filter((e) => e.t === 'ultimate' && e.src === u.uid).length;
    const gain = tuning.fatigueBattle + tuning.fatigueUlt * ults + (u.hp <= 0 ? tuning.fatigueKo : 0);
    out[u.defId] = (out[u.defId] ?? 0) + gain;
  }
  return out;
}

const clamp = (v: number, max: number): number => Math.max(0, Math.min(max, v));

/**
 * Progress with `gains` added to each character's 피로도, capped at overheatAt (input untouched).
 * @example addFatigue(p, { taeho: 40 }, tuning)
 */
export function addFatigue(p: Progress, gains: Record<string, number>, tuning: Pick<Tuning, 'overheatAt'>): Progress {
  const fatigue = { ...p.fatigue };
  for (const [c, g] of Object.entries(gains)) fatigue[c] = clamp((fatigue[c] ?? 0) + g, tuning.overheatAt);
  return { ...p, fatigue };
}

/** The characters overheated in `after` who were not in `before` (what a run's 피로도 just did). */
export function newlyOverheated(before: Progress, after: Progress, tuning: Pick<Tuning, 'overheatAt'>): string[] {
  return Object.keys(after.fatigue).filter((c) => isOverheated(after, c, tuning) && !isOverheated(before, c, tuning));
}

/** Why a care action could not be done. */
export type CareRefusal = 'unknown' | 'overheated' | 'noChance';

/**
 * One care action on `char`: spends a 케어 기회, adds the action's affection and moves his 피로도
 * (between 0 and overheatAt; a training session can bring on 과열). Refused for an unknown action,
 * an overheated character (he needs 과열 진정) or no care chance left. Input untouched.
 * @example const r = applyCare(p, 'taeho', 'talk', tuning); if ('progress' in r) void commitProgress(this, r.progress);
 */
export function applyCare(
  p: Progress, char: string, actionId: string, tuning: Pick<Tuning, 'overheatAt'>,
): { progress: Progress; action: CareAction } | { error: CareRefusal } {
  const action = CARE_ACTIONS.find((a) => a.id === actionId);
  if (!action) return { error: 'unknown' };
  if (isOverheated(p, char, tuning)) return { error: 'overheated' };
  if (p.careLeft < 1) return { error: 'noChance' };
  const out = addAffection(p, char, action.affection);
  return {
    action,
    progress: { ...out, careLeft: p.careLeft - 1, fatigue: { ...out.fatigue, [char]: clamp(fatigueOf(p, char) + action.fatigue, tuning.overheatAt) } },
  };
}

/**
 * 과열 진정: `char`'s 피로도 back to 0 and overheatAffection more affection. Spends no care chance.
 * Who plays the scene is the caller's (bondScene); the scene's own rewards come when it ends.
 */
export function calmOverheat(p: Progress, char: string, tuning: Pick<Tuning, 'overheatAffection'>): Progress {
  const out = addAffection(p, char, tuning.overheatAffection);
  return { ...out, fatigue: { ...out.fatigue, [char]: 0 } };
}

/**
 * The adult scene calming `char` plays at `now`: his first adult scene by stage that is unlocked
 * and not yet seen, or null — then the scene is passed and only affection changes (the user's
 * rule: an already unlocked and seen scene is not played again here; the gallery replays it). A
 * season scene plays only while an event leading to it is open (events.ts seasonShut: the pack
 * may ship it before its event, and after the event it is gone with it), and a scene that stands
 * in for content this boot does not have (SceneDef `standIn`) never.
 * @example const scene = bondScene(pack, p, statsOf(ctx), 'taeho', ctx.clock.now());
 */
export function bondScene(pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock, char: string, now: number): SceneDef | null {
  const shut = seasonShut(pack, now).scenes;
  const mine = Object.values(pack.scenes)
    .filter((s) => s.kind === 'adult' && s.char === char && !s.standIn && !p.seenScenes.includes(s.id) && !shut.has(s.id))
    .sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0));
  return mine.find((s) => evaluate(s.requires, p, statsOf).ok) ?? null;
}

/**
 * The party that sorties: the 고정 출격 members `fixed` (party.ts fixedMembers) first, then the
 * saved party's other members, all of them ones the pack knows who are not overheated, at most
 * partyMax. While a fixed member is overheated the hunt is not started at all (hotFixed); this
 * leaves him out like any overheated member.
 * @example startRun(runId, sortieParty(p, pack, tuning, fixedMembers(pack, p, runId, tuning.partyMax)), pack, rng, tuning)
 */
export function sortieParty(p: Progress, pack: ContentPack, tuning: Pick<Tuning, 'overheatAt' | 'partyMax'>, fixed: readonly string[] = []): string[] {
  const ok = (c: string): boolean => c in pack.characters && !isOverheated(p, c, tuning);
  return [...fixed.filter(ok), ...p.party.filter((c) => !fixed.includes(c) && ok(c))].slice(0, tuning.partyMax);
}

/**
 * The 고정 출격 members of `fixed` who are overheated, in its order (정하실 것 8): while there is
 * one the hunt does not start, and 출격 sends him to 과열 진정 in the care room instead.
 * @example hotFixed(progress, fixedMembers(pack, progress, runId, tuning.partyMax), tuning)[0] // 'taeho'
 */
export function hotFixed(p: Progress, fixed: readonly string[], tuning: Pick<Tuning, 'overheatAt'>): string[] {
  return fixed.filter((c) => isOverheated(p, c, tuning));
}

/**
 * What keeps `char`'s care closed: the first unmet condition of the current chapter's care
 * (interact) node for him while that node is locked, else null (care is open; a character with no
 * such node is always open). 과열 진정 ignores it.
 */
export function careLock(pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock, char: string): ConditionView | null {
  const node = chapterNodes(pack, p, statsOf).find((n) => n.type === 'interact' && n.ref === char);
  if (!node || node.state !== 'locked') return null;
  return node.conditions.find((c) => !c.met) ?? { text: '잠김', met: false };
}
