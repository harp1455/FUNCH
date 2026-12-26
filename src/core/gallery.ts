// The recollection gallery's data (R11, docs/ui/ui-direction.md §3.12): every adult scene in
// one of three states — seen (replay), unlocked but unseen (playable, NEW), locked (with each
// condition and whether it is met). Pure: no Phaser.
import { evaluate } from './conditions';
import { seasonShut } from './events';
import { describeCondition, sceneTitle, type ConditionView } from './labels';
import type { Progress } from './progress';
import { standInCondition } from './standIn';
import type { ContentPack, SceneDef, StatBlock } from './types';

/** A gallery card's state. */
export type GalleryState = 'seen' | 'new' | 'locked';

/** One adult scene as the gallery shows it. */
export type GalleryEntry = {
  /** SceneDef id (what StoryScene plays). */
  id: string;
  /** The scene's character, or null when it has none. */
  char: string | null;
  /** Display title, e.g. "카이 · 1단계" (see sceneTitle). */
  title: string;
  state: GalleryState;
  /** Every condition of the scene in data order, met or not; a stand-in's reason last (standIn.ts). */
  conditions: ConditionView[];
};

/**
 * Every adult scene of the pack, grouped by character in pack (roster) order, then by stage;
 * scenes with no known character come last. A scene that stands in for content this boot does not
 * have (SceneDef `standIn`, whose reason ends its conditions) is `locked`, seen or not: a replay
 * would show the stand-in's text. Otherwise a scene in `seenScenes` is `seen` whatever its
 * conditions say now, else `new` when `evaluate(requires)` is ok, else `locked`.
 * @example galleryEntries(pack, progress, c => effectiveStats(c, progress, pack))
 */
export function galleryEntries(pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock): GalleryEntry[] {
  const order = Object.keys(pack.characters);
  const rank = (s: SceneDef): number => {
    const i = s.char ? order.indexOf(s.char) : -1;
    return i < 0 ? order.length : i;
  };
  const adult = Object.values(pack.scenes).filter((s) => s.kind === 'adult');
  const sorted = adult
    .map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s) - rank(b.s) || (a.s.stage ?? 0) - (b.s.stage ?? 0) || a.i - b.i)
    .map(({ s }) => s);
  return sorted.map((s) => {
    const stand = standInCondition(s);
    const state: GalleryState = stand ? 'locked' : p.seenScenes.includes(s.id) ? 'seen' : evaluate(s.requires, p, statsOf).ok ? 'new' : 'locked';
    const conditions = s.requires.map((c) => describeCondition(c, pack, p, statsOf));
    return {
      id: s.id,
      char: s.char && s.char in pack.characters ? s.char : null,
      title: sceneTitle(pack, s.id),
      state,
      conditions: stand ? [...conditions, stand] : conditions,
    };
  });
}

/**
 * `entries` without the scenes of a character who is not on the roster yet (one still to join),
 * in their order; a scene with no known character (`char` null) stays. The gallery screen lists
 * these and the lobby's 회상 tile counts them, so both say the same "해금 x / n".
 * @example onRoster(galleryVisible(galleryEntries(pack, p, statsOf), pack, p, now), p)
 */
export function onRoster<E extends Pick<GalleryEntry, 'char'>>(entries: readonly E[], p: Pick<Progress, 'roster'>): E[] {
  return entries.filter((e) => e.char === null || p.roster.includes(e.char));
}

/** True when some scene is unlocked but not yet seen (the lobby's 회상 tile shows NEW). */
export function galleryHasNew(entries: readonly GalleryEntry[]): boolean {
  return entries.some((e) => e.state === 'new');
}

/**
 * The lowest affection any scene playable at `now` asks of `char` above what the player has now,
 * or null when none asks for more. A season scene counts only while an event leading to it is
 * open (events.ts seasonShut), and a scene that stands in for content this boot does not have
 * (standIn.ts) not at all, so the bar never fills toward a scene that cannot be reached. The
 * lobby's affection bar and the care room's fill toward it.
 * @example nextAffectionGoal(pack, progress, 'kai', ctx.clock.now()) // 10 on a new game
 */
export function nextAffectionGoal(pack: ContentPack, p: Progress, char: string, now: number): number | null {
  const have = p.affection[char] ?? 0, shut = seasonShut(pack, now).scenes;
  let goal: number | null = null;
  for (const s of Object.values(pack.scenes)) {
    if (shut.has(s.id) || s.standIn) continue;
    for (const c of s.requires) {
      if (c.kind === 'affection' && c.char === char && c.gte > have && (goal === null || c.gte < goal)) goal = c.gte;
    }
  }
  return goal;
}

/**
 * The entries that were locked in `before` and are not locked in `after` (same pack, two
 * progresses), in `after`'s order: what a run's rewards just unlocked.
 * @example newlyUnlocked(galleryEntries(pack, p0, s0), galleryEntries(pack, p1, s1))
 */
export function newlyUnlocked(before: readonly GalleryEntry[], after: readonly GalleryEntry[]): GalleryEntry[] {
  const wasLocked = new Set(before.filter((e) => e.state === 'locked').map((e) => e.id));
  return after.filter((e) => e.state !== 'locked' && wasLocked.has(e.id));
}
