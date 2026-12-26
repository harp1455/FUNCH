// A companion's way to his next 결속 장면 (통합 할 일 5; critique 9, 새4, 22): the scene the bars of
// the lobby, the care room, the result and the 강화 window fill toward, counted over every kind of
// condition (affection, stat, quest, flag, scene seen), not affection alone; which scenes a change
// of progress (a care action, a run, an upgrade) just opened; and what a scene gives the first time
// it is seen. Pure: no Phaser.
import { evaluate } from './conditions';
import { galleryVisible } from './eventViews';
import { seasonShut } from './events';
import { galleryEntries, newlyUnlocked, onRoster, type GalleryEntry } from './gallery';
import { describeCondition, modsLine, sceneTitle, type ConditionView } from './labels';
import type { Progress } from './progress';
import { standInCondition } from './standIn';
import { effectiveStats } from './stats';
import { sceneHeat } from './story';
import type { ContentPack, HeatChange, SceneDef, StatBlock } from './types';

/** The scene a companion's bond goes to next, and how far along he is. */
export type BondGoal = {
  /** SceneDef id of the scene. */
  sceneId: string;
  /** Its display title, e.g. "강태호 · 2단계" (labels.ts sceneTitle). */
  title: string;
  /** Its stage, or null when it has none. */
  stage: number | null;
  /** True when it is open and not seen yet: it can be played now (지금 보기). */
  ready: boolean;
  /** Every condition in data order, met or not; a stand-in's reason last (standIn.ts). */
  conditions: ConditionView[];
  /** How many of `conditions` are met. */
  met: number;
  /** How many conditions there are. */
  total: number;
  /**
   * How far along, 0..1: the mean over `conditions` of 1 for a met one, its own ratio for an unmet
   * number (affection, stat), 0 for another unmet one. 1 for a scene that asks nothing.
   */
  ratio: number;
};

/**
 * Stats bound to progress `p` for condition checks; a character the pack does not have (an id a
 * condition names that a later pack dropped) counts as all zero instead of throwing.
 * @example evaluate(scene.requires, p, statsFor(pack, p))
 */
export function statsFor(pack: ContentPack, p: Progress): (char: string) => StatBlock {
  return (char) => (char in pack.characters ? effectiveStats(char, p, pack) : { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, reflect: 0 });
}

/** The mean progress of `views` (see BondGoal.ratio). */
export function conditionRatio(views: readonly ConditionView[]): number {
  if (views.length === 0) return 1;
  const sum = views.reduce((n, v) => n + (v.met ? 1 : v.progress ? Math.max(0, Math.min(1, v.progress.ratio)) : 0), 0);
  return sum / views.length;
}

/**
 * The 결속 장면 `char` goes to next at `now`, with every condition and how far along he is. Of his
 * adult scenes he has not seen, leaving out season scenes shut at `now` (events.ts seasonShut:
 * before their event and after it), sorted by stage (then data order): the first one that is open,
 * as care.ts bondScene picks on the same progress (과열 진정 picks with its affection counted, so
 * the care room asks again with that progress while he is overheated), so the bars never point
 * past a scene he can watch; when none is open, the first of them. A scene that stands in for
 * content this boot does not have (SceneDef `standIn`) is still his next one, never ready, with
 * its reason as the last condition: the bar says why it waits instead of pointing past it. Null
 * when he has no unseen scene left: the bars then say 다음 결속 준비 중.
 * @example nextBond(pack, progress, statsOf(ctx), 'taeho', ctx.clock.now())?.title // '강태호 · 2단계'
 */
export function nextBond(pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock, char: string, now: number): BondGoal | null {
  const shut = seasonShut(pack, now).scenes;
  const mine = Object.values(pack.scenes)
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.kind === 'adult' && s.char === char && !p.seenScenes.includes(s.id) && !shut.has(s.id))
    .sort((a, b) => (a.s.stage ?? 0) - (b.s.stage ?? 0) || a.i - b.i)
    .map(({ s }) => s);
  const next = mine.find((s) => !s.standIn && evaluate(s.requires, p, statsOf).ok) ?? mine[0];
  if (!next) return null;
  const stand = standInCondition(next);
  const own = next.requires.map((c) => describeCondition(c, pack, p, statsOf));
  const conditions = stand ? [...own, stand] : own;
  const met = conditions.filter((c) => c.met).length;
  return {
    sceneId: next.id,
    title: sceneTitle(pack, next.id),
    stage: next.stage ?? null,
    ready: !stand && evaluate(next.requires, p, statsOf).ok,
    conditions,
    met,
    total: conditions.length,
    ratio: conditionRatio(conditions),
  };
}

/**
 * The 회상 entries as the lobby and the gallery count them at `now`: every adult scene
 * (galleryEntries) less the season scenes the gallery leaves out (galleryVisible) and the scenes of
 * characters still to join (onRoster).
 */
export function bondEntries(pack: ContentPack, p: Progress, now: number): GalleryEntry[] {
  return onRoster(galleryVisible(galleryEntries(pack, p, statsFor(pack, p)), pack, p, now), p);
}

/**
 * The 결속 장면 that were locked under `before` and are open under `after` (two progresses of the
 * same pack at `now`, in the gallery's order), optionally only `char`'s: what a care action, a run
 * or an upgrade just opened. A scene already seen does not count.
 * @example const opened = bondsOpened(ctx.pack, ctx.progress, next, ctx.clock.now(), 'ijun');
 */
export function bondsOpened(pack: ContentPack, before: Progress, after: Progress, now: number, char?: string): GalleryEntry[] {
  return newlyUnlocked(bondEntries(pack, before, now), bondEntries(pack, after, now))
    .filter((e) => e.state === 'new' && (char === undefined || e.char === char));
}

/**
 * The scenes of `char` a 과열 진정 may play again at `now` (다시 보기 / 빨리 보기): his adult scenes he
 * has seen that are not stand-ins (a replay would show a stand-in's text), the one he saw last
 * first (Progress.seenScenes is in first-view order). Season scenes stay in after their event, as
 * in the gallery (events.ts galleryHidden hides only unseen ones).
 * @example replayable(pack, progress, 'taeho')[0] // the scene the calm offers first
 */
export function replayable(pack: ContentPack, p: Progress, char: string): SceneDef[] {
  return p.seenScenes
    .map((id) => pack.scenes[id])
    .filter((s): s is SceneDef => s !== undefined && s.kind === 'adult' && s.char === char && s.standIn === undefined)
    .reverse();
}

/**
 * What seeing `scene` for the first time gives, as lines for the reward panel and the 새 결속 장면
 * call: its stat bonus ("강태호 공격력 +3"), its affection ("백이준 호감도 +2") and its
 * onComplete.heat, one row per character ("카이 히트 +40"); [] when it gives none. `heat` is the
 * change a first view actually makes on the save it starts from (story.ts firstViewHeat: after the
 * release, each change clamped, none for a character it leaves where he was); without it, each
 * character's changes as the data gives them, summed. (The release of his 히트 a 결속 장면 gives
 * depends on the save, so the reward panel adds it: bondView.ts bondReward.)
 * @example firstViewGains(pack, pack.scenes.taeho_adult_1) // ['강태호 공격력 +3']
 * @example firstViewGains(pack, scene, firstViewHeat(progress, scene, tuning)) // [..., '백이준 히트 -34']
 */
export function firstViewGains(pack: ContentPack, scene: SceneDef, heat: readonly HeatChange[] = dataHeat(scene)): string[] {
  const out: string[] = [];
  const name = (id: string): string => pack.characters[id]?.name ?? id;
  const sign = (n: number): string => `${n > 0 ? '+' : ''}${n}`;
  const bonus = scene.onComplete.statBonus;
  if (bonus && Object.keys(bonus.mods).length > 0) out.push(`${name(bonus.char)} ${modsLine({ mods: bonus.mods })}`);
  const aff = scene.onComplete.affection;
  if (aff && aff.delta !== 0) out.push(`${name(aff.char)} 호감도 ${sign(aff.delta)}`);
  for (const h of heat) if (h.delta !== 0) out.push(`${name(h.char)} 히트 ${sign(h.delta)}`);
  return out;
}

/** `scene`'s onComplete.heat summed per character, in the order it first names each; none that sums to 0. */
function dataHeat(scene: SceneDef): HeatChange[] {
  const sums = new Map<string, number>();
  for (const h of sceneHeat(scene)) sums.set(h.char, (sums.get(h.char) ?? 0) + h.delta);
  return [...sums].map(([char, delta]) => ({ char, delta })).filter((h) => h.delta !== 0);
}
