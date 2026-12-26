// 토벌 뒤 이벤트 (통합 할 일 8; the user's idea of 2026-12-24): episode scenes (SceneDef kind
// `episode`, shown as 이벤트 장면) that a hunt's result screen offers, and how 회상 lists them.
// Not the season events (core/events.ts, EventDef): those are time windows on the event hub; an
// episode is a scene the hunts lead to.
//   which     after a won run, the first open story episode that follows the run; when there is
//             none, the first open place or attack episode that follows it. After a lost run (one
//             that fought a battle), the first open attack episode that follows it. One at most,
//             in data order within a kind (정하실 것 10). The run's own `next` story comes before
//             any episode (the result screen asks it first).
//   follows   an episode follows a run when its `episode.runs` names the run, or its
//             `episode.place` is the run's `stage` (the place the hunt is in), and its companions
//             went on that hunt: its `char` and its `episode.cast` (castOf) are all in the party.
//   open      an episode, playable (standIn.ts: its real script is in this boot's content), not
//             seen yet, its `requires` met, and, an attack, its companion's first 결속 장면 seen
//             (정하실 것 9: no one meets an attack before his first 결속 장면). A seen episode never
//             plays by itself again: 회상 replays it.
//   회상       every episode, by companion (roster order), the ones of no companion last: seen ones
//             replay, the others say where they are met.
// Pure: no Phaser.
import { evaluate } from './conditions';
import { characterName, describeCondition, runTitle, sceneTitle, type ConditionView } from './labels';
import type { Progress } from './progress';
import { standInCondition } from './standIn';
import type { ContentPack, EpisodeType, RunDef, SceneDef, StatBlock } from './types';

/** What each kind of episode is called (회상's event cards, the result screen's button). */
export const EPISODE_TYPE_NAMES: Record<EpisodeType, string> = { story: '이야기 이벤트', place: '장소 이벤트', attack: '습격 이벤트' };

/** The episode types, in the order validatePack names them. */
export const EPISODE_TYPES: readonly EpisodeType[] = ['story', 'place', 'attack'];

/** True for an episode scene (이벤트 장면). */
export function isEpisode(s: Pick<SceneDef, 'kind'> | undefined): boolean {
  return s?.kind === 'episode';
}

/**
 * The 결속 장면 an attack on `char` waits for: his adult scene of the lowest stage (a scene with no
 * stage counts as 0, then data order), or null when the pack has none for him.
 * @example firstBond(pack, 'taeho')?.id // 'taeho_adult_1'
 */
export function firstBond(pack: ContentPack, char: string): SceneDef | null {
  const mine = Object.values(pack.scenes)
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.kind === 'adult' && s.char === char)
    .sort((a, b) => (a.s.stage ?? 0) - (b.s.stage ?? 0) || a.i - b.i);
  return mine[0]?.s ?? null;
}

/**
 * What an attack waits for besides its `requires`, as one condition: its companion's first 결속
 * 장면 seen. Null for any other episode. An attack whose companion has no 결속 장면 (or that names
 * none: validatePack refuses it) waits for something that never comes, shown as such.
 */
function gateOf(pack: ContentPack, p: Progress, s: SceneDef, statsOf: (char: string) => StatBlock): ConditionView | null {
  if (s.episode?.type !== 'attack') return null;
  const first = s.char ? firstBond(pack, s.char) : null;
  if (!first) return { text: `${s.char ? characterName(pack, s.char) : '동료'}의 결속 장면이 아직 없습니다`, met: false };
  return describeCondition({ kind: 'sceneSeen', id: first.id }, pack, p, statsOf);
}

/**
 * True when episode `s` may play after a hunt now (see the file comment): an episode, playable,
 * not in `seenScenes`, its `requires` met, and an attack's companion has seen his first 결속 장면.
 * @example episodeOpen(pack, progress, statsOf(ctx), pack.scenes.ep_gym_attack)
 */
export function episodeOpen(pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock, s: SceneDef): boolean {
  if (s.kind !== 'episode' || s.standIn !== undefined || p.seenScenes.includes(s.id)) return false;
  if (!evaluate(s.requires, p, statsOf).ok) return false;
  const gate = gateOf(pack, p, s, statsOf);
  return gate === null || gate.met;
}

/**
 * The companions an episode needs on the hunt: its `char`, then its `episode.cast`, once each.
 * @example castOf(pack.scenes.ch1_ep_redev_place) // ['taeho', 'ijun', 'mujin']
 */
export function castOf(s: Pick<SceneDef, 'char' | 'episode'>): string[] {
  const out: string[] = [];
  for (const id of [s.char, ...(Array.isArray(s.episode?.cast) ? s.episode.cast : [])]) {
    if (typeof id === 'string' && !out.includes(id)) out.push(id);
  }
  return out;
}

/** True when every companion episode `s` needs (castOf) is in `party`, the members who went on the hunt. */
export function sortied(s: Pick<SceneDef, 'char' | 'episode'>, party: readonly string[]): boolean {
  return castOf(s).every((id) => party.includes(id));
}

/** True when episode `s` follows `run`: its `episode.runs` names the run, or its `episode.place` is the run's `stage`. */
export function followsRun(s: Pick<SceneDef, 'episode'>, run: Pick<RunDef, 'id' | 'stage'>): boolean {
  const ep = s.episode;
  if (!ep) return false;
  return (Array.isArray(ep.runs) && ep.runs.includes(run.id)) || (typeof ep.place === 'string' && ep.place !== '' && ep.place === run.stage);
}

/**
 * The episode the result screen offers after a finished run of `runId` that `party` went on,
 * judged on `p`, the progress the run has just made (finishRun): `won`, the first open story
 * episode that follows the run, else the first open place or attack one; `lost` (a lost run that
 * fought a battle; the caller leaves out one given up before its first), the first open attack
 * episode that follows it. Only episodes whose companions all went (sortied). Data order within a
 * kind. Null when there is none, and for a run the pack does not have.
 * @example huntEpisode(ctx.pack, after, statsOf(ctx), rs.runId, rs.party, rs.status === 'won' ? 'won' : 'lost')
 */
export function huntEpisode(
  pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock, runId: string, party: readonly string[], outcome: 'won' | 'lost',
): string | null {
  const run = Object.hasOwn(pack.runs, runId) ? pack.runs[runId] : undefined;
  if (!run) return null;
  const open = Object.values(pack.scenes).filter((s) => followsRun(s, run) && sortied(s, party) && episodeOpen(pack, p, statsOf, s));
  const of = (...types: EpisodeType[]) => open.find((s) => s.episode !== undefined && types.includes(s.episode.type));
  const pick = outcome === 'won' ? of('story') ?? of('place', 'attack') : of('attack');
  return pick?.id ?? null;
}

/** One episode as 회상 lists it. */
export type EpisodeEntry = {
  /** SceneDef id (what StoryScene plays). */
  id: string;
  /** The companion it belongs to (his tab's 이벤트 row), or null: 회상's 이벤트 tab (several companions). */
  char: string | null;
  /** Display title (labels.ts sceneTitle). */
  title: string;
  /** Its kind of event, or null for an episode with no `episode` (never offered after a hunt). */
  type: EpisodeType | null;
  /** Everyone it needs on the hunt (castOf: its companion, then `episode.cast`): 회상 lists it once all of them have joined (castJoined). */
  cast: string[];
  /** `seen`: replayable; `locked`: not seen yet (or it stands in for content this boot does not have). */
  state: 'seen' | 'locked';
  /**
   * For a locked one, where and when it is met: the hunts it follows first (unmet), then its
   * `requires` and an attack's wait for his first 결속 장면, met or not, then who must go on the
   * hunt ("출격: …", unmet: it is judged at a hunt's end); a stand-in's reason last.
   * Empty for a seen one that plays.
   */
  conditions: ConditionView[];
};

/** "<hunt> 승리 뒤" (story, place) or "<hunt> 뒤" (attack, also after a loss), naming the first hunt it follows and how many more. */
function whereLine(pack: ContentPack, s: SceneDef): ConditionView {
  const runs = Object.values(pack.runs).filter((r) => followsRun(s, r));
  if (runs.length === 0) return { text: '아직 만날 수 있는 토벌이 없습니다', met: false };
  const more = runs.length > 1 ? ` 외 ${runs.length - 1}곳` : '';
  return { text: `${runTitle(pack, runs[0].id)}${more} ${s.episode?.type === 'attack' ? '뒤' : '승리 뒤'}`, met: false };
}

/**
 * Every episode of the pack as 회상 lists it: grouped by companion in pack (roster) order, those of
 * no known companion last, data order within. A seen episode is `seen` with no conditions, unless
 * it stands in for content this boot does not have (SceneDef `standIn`): then `locked` with the
 * reason, since a replay would show the stand-in's text. An unseen one is `locked` with where it
 * is met (whereLine), its conditions, an attack's wait (gateOf), who must go on the hunt, and a
 * stand-in's reason last.
 * The caller leaves out the episodes of companions still to join: gallery.ts onRoster by its
 * companion, then castJoined by everyone it needs (an episode of no one names its cast).
 * @example castJoined(onRoster(episodeEntries(pack, progress, statsOf(ctx)), progress), progress)
 */
export function episodeEntries(pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock): EpisodeEntry[] {
  const order = Object.keys(pack.characters);
  const rank = (s: SceneDef): number => {
    const i = s.char ? order.indexOf(s.char) : -1;
    return i < 0 ? order.length : i;
  };
  return Object.values(pack.scenes)
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.kind === 'episode')
    .sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i)
    .map(({ s }) => {
      const stand = standInCondition(s);
      const seen = p.seenScenes.includes(s.id);
      const own = seen ? [] : [whereLine(pack, s), ...s.requires.map((c) => describeCondition(c, pack, p, statsOf))];
      const gate = seen ? null : gateOf(pack, p, s, statsOf);
      const cast = castOf(s);
      const crew = !seen && cast.length > 0 ? [{ text: `출격: ${cast.map((id) => characterName(pack, id)).join(', ')}`, met: false }] : [];
      const conditions = [...own, ...(gate ? [gate] : []), ...crew, ...(stand ? [stand] : [])];
      return {
        id: s.id,
        char: s.char && s.char in pack.characters ? s.char : null,
        title: sceneTitle(pack, s.id),
        type: s.episode?.type ?? null,
        cast,
        state: seen && !stand ? 'seen' : 'locked',
        conditions,
      };
    });
}

/**
 * `entries` without the episodes that need someone not on the roster yet (EpisodeEntry `cast`), in
 * their order, so 회상 names no companion before he joins: an episode of no one (`char` null) is
 * kept by onRoster, and its cast may hold one still to join.
 * @example castJoined(onRoster(episodeEntries(pack, p, statsOf), p), p)
 */
export function castJoined<E extends Pick<EpisodeEntry, 'cast'>>(entries: readonly E[], p: Pick<Progress, 'roster'>): E[] {
  return entries.filter((e) => e.cast.every((id) => p.roster.includes(id)));
}
