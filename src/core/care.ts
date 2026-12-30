// 케어, 히트 and 과열 (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §2-§3, and its
// 2026-12-26 world rules in docs/superpowers/specs/2026-12-26-heat-world-design.md). The gauge is
// called 히트 on screen and `fatigue` in code and in the save (Progress.fatigue); it is not the
// battle's team 열기 (BattleState.heat).
//   fatigue   a 점화자 who uses his power or gets hurt gets 히트: every battle leaves some on each
//             ally who fought it (battleFatigue), more per ultimate and when he fell; a finished run
//             adds the run's total to progress, each character capped at tuning.overheatAt.
//   overheat  at overheatAt a character is 과열 (overheated): he cannot sortie (sortieParty) and the
//             ordinary care actions are closed to him until he is calmed (calmOverheat).
//   care      the care actions of data/care_actions.json, each spending one 케어 기회 (careLeft; a
//             finished run that fought refills it to tuning.careMax, a 소탕 does not): affection up;
//             함께 훈련 also raises 히트.
//             No care action lowers it (food, rest, talk or cooling never calm it; applyCare
//             guards it).
//   calm      과열 진정 spends no chance: 히트 released to 0, overheatAffection more affection, and
//             the first adult scene of his that is unlocked and not yet seen plays (bondScene; a
//             season scene only while its event is open); when there is none the scene is passed
//             and only the affection changes.
// A scene may move this gauge on its first full view (SceneDef onComplete.heat, e.g. 「첫 과열」),
// and the first full view of a 결속 장면 or an attack episode releases its character's 히트 to 0
// (story.ts finishStory). 폭주 itself (무진's) stays in scenes, flags and its runs (spec §5).
// Pure: no Phaser.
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
  /**
   * 히트 change (Progress.fatigue): 0 for talk, meal and rest (affection only), positive for a
   * training session. Never lowers it: applyCare adds no negative value. Only 과열 진정, the first
   * full view of his 결속 장면 or of an attack episode on him, and a negative onComplete.heat on a
   * scene's first full view lower it (Progress.fatigue).
   */
  fatigue: number;
};

/** The care actions in menu order. */
export const CARE_ACTIONS: readonly CareAction[] = actionsFile.actions;

/** A character's 히트 (Progress.fatigue; 0 when the save has no entry). */
export function fatigueOf(p: Progress, char: string): number {
  return p.fatigue[char] ?? 0;
}

/** True when `char` is overheated: his 히트 has reached tuning.overheatAt. */
export function isOverheated(p: Progress, char: string, tuning: Pick<Tuning, 'overheatAt'>): boolean {
  return fatigueOf(p, char) >= tuning.overheatAt;
}

/**
 * Where a character's 히트 stands, for every screen that draws it as a bar or a state word (care
 * room, lobby, result rows, the roster): `over` at tuning.overheatAt (과열, isOverheated), `warm`
 * from tuning.heatWarm's share of it (달아오름), else `calm` (안정). The screens map it to a theme
 * colour (ui/marks.ts HEAT_TONE) and to a word (HEAT_WORDS), so the same 히트 reads the same on each.
 * @example heatLevel({ ...p, fatigue: { taeho: 20 } }, 'taeho', { overheatAt: 100, heatWarm: 0.6 }) // 'calm'
 * @example heatLevel({ ...p, fatigue: { taeho: 60 } }, 'taeho', { overheatAt: 100, heatWarm: 0.6 }) // 'warm'
 */
export function heatLevel(p: Progress, char: string, tuning: Pick<Tuning, 'overheatAt' | 'heatWarm'>): HeatLevel {
  if (isOverheated(p, char, tuning)) return 'over';
  return fatigueOf(p, char) >= tuning.overheatAt * tuning.heatWarm ? 'warm' : 'calm';
}

/** A character's 히트 level (heatLevel): 안정, 달아오름 or 과열. */
export type HeatLevel = 'calm' | 'warm' | 'over';

/** The state word of each 히트 level, as the care room's status panel says it. */
export const HEAT_WORDS: Readonly<Record<HeatLevel, string>> = { calm: '안정', warm: '달아오름', over: '과열' };

/** Roster characters the pack knows who are overheated, in roster order. */
export function overheatedIds(p: Progress, pack: ContentPack, tuning: Pick<Tuning, 'overheatAt'>): string[] {
  return p.roster.filter((c) => c in pack.characters && isOverheated(p, c, tuning));
}

/**
 * The 히트 one battle leaves, by character id: each ally on the field gets fatigueBattle, plus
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
 * Progress with `gains` added to each character's 히트, kept within 0..overheatAt (input untouched).
 * @example addFatigue(p, { taeho: 40 }, tuning)
 */
export function addFatigue(p: Progress, gains: Record<string, number>, tuning: Pick<Tuning, 'overheatAt'>): Progress {
  const fatigue = { ...p.fatigue };
  for (const [c, g] of Object.entries(gains)) fatigue[c] = clamp((fatigue[c] ?? 0) + g, tuning.overheatAt);
  return { ...p, fatigue };
}

/** The characters overheated in `after` who were not in `before` (what a run's 히트 just did). */
export function newlyOverheated(before: Progress, after: Progress, tuning: Pick<Tuning, 'overheatAt'>): string[] {
  return Object.keys(after.fatigue).filter((c) => isOverheated(after, c, tuning) && !isOverheated(before, c, tuning));
}

/** Why a care action could not be done. */
export type CareRefusal = 'unknown' | 'overheated' | 'noChance';

/**
 * One care action on `char`: spends a 케어 기회, adds the action's affection and raises his 히트 by
 * the action's `fatigue` (함께 훈련; up to overheatAt, so it can bring on 과열). It never lowers 히트,
 * whatever the data says: talk, food and rest do not calm it. Refused for an unknown action,
 * an overheated character (he needs 과열 진정) or no care chance left. Input untouched. `actions`
 * is the list the action is looked up in (default CARE_ACTIONS; a test passes its own).
 * @example const r = applyCare(p, 'taeho', 'talk', tuning); if ('progress' in r) void commitProgress(this, r.progress);
 */
export function applyCare(
  p: Progress, char: string, actionId: string, tuning: Pick<Tuning, 'overheatAt'>, actions: readonly CareAction[] = CARE_ACTIONS,
): { progress: Progress; action: CareAction } | { error: CareRefusal } {
  const action = actions.find((a) => a.id === actionId);
  if (!action) return { error: 'unknown' };
  if (isOverheated(p, char, tuning)) return { error: 'overheated' };
  if (p.careLeft < 1) return { error: 'noChance' };
  const out = addAffection(p, char, action.affection);
  return {
    action,
    progress: { ...out, careLeft: p.careLeft - 1, fatigue: { ...out.fatigue, [char]: clamp(fatigueOf(p, char) + Math.max(0, action.fatigue), tuning.overheatAt) } },
  };
}

/**
 * 과열 진정: `char`'s 히트 released to 0 and overheatAffection more affection. Spends no care chance.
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
