import type { ContentPack, SceneDef, StatBlock } from './types';
import { conditionMet } from './conditions';
import { defaultTuning, type Tuning } from './tuning';

/**
 * Schema version of `Progress`; the save layer aliases this as its save version.
 * v2 added `playerName` (R24: the protagonist is a blank character the player names).
 * v3 migrates old saves off characters whose `joins` were never met (the story cast joins).
 * v4 added `fatigue` and `careLeft` (spec 2026-12-21-lobby-care-overheat: 피로도, 과열, 케어).
 */
export const PROGRESS_VERSION = 4;

/** All persistent player progress. Plain JSON-serialisable data. */
export type Progress = {
  version: number;
  chapter: string;
  questsDone: string[];
  flags: string[];
  seenScenes: string[];
  affection: Record<string, number>;
  upgradeLevels: Record<string, Partial<Record<keyof StatBlock, number>>>;
  sceneBonuses: Record<string, Partial<StatBlock>>;
  outfit: Record<string, string>;
  party: string[];
  roster: string[];
  exp: Record<string, number>;
  currency: number;
  /** The name the player gave the protagonist; '' until the title's name entry is confirmed. */
  playerName: string;
  /**
   * 히트 by character (called 피로도 before 2026-12-26; the field keeps its name), 0..tuning
   * overheatAt; a missing entry is 0. Battles add to it (core/care.ts battleFatigue), so do 함께
   * 훈련 and a positive onComplete.heat. Only four things lower it (world-rules §4): 과열 진정 and
   * the first full view of his 결속 장면 or of an attack episode on him release it to 0, and a
   * negative onComplete.heat takes its amount off on a scene's first full view (story.ts
   * finishStory). At overheatAt the character is 과열 (overheated). Not the battle's team 열기.
   */
  fatigue: Record<string, number>;
  /** 케어 기회: care actions left until the next finished run that fought (not a 소탕) refills them to tuning.careMax. */
  careLeft: number;
  /**
   * Season rewards claimed, as "<eventId>:<rewardId>" (core/events.ts); a rerun's claims are saved
   * under the original event's id. Optional and absent on a new game: a save without it has
   * claimed none (no save version change, spec §2.3).
   */
  eventClaims?: string[];
  /**
   * Titles the player has earned from season rewards, in the order earned (core/events.ts
   * claimReward). Optional; absent means none.
   */
  titles?: string[];
  /**
   * The title the player chose to show with his name (core/titles.ts withTitle). Optional; absent
   * means none, and so does one that is not among `titles` (core/titles.ts shownTitle). Not the
   * honorific scripts call him by (config meta.playerTitle, `{{title}}`).
   */
  title?: string;
  /**
   * One-time repairs this save has had, by name (standIn.ts STAND_IN_REPAIR). Optional; absent
   * means none (no save version change: an older build ignores it).
   */
  repairs?: string[];
  /**
   * Per hunt, by run id: its record (HuntRecord). Optional; absent means no record, and so does a
   * hunt with no entry (no save version change: an older build ignores it, spec
   * 2026-12-26-battle-teaching §5). finishRun keeps it.
   */
  hunts?: Record<string, HuntRecord>;
  /**
   * The hunt in progress (core/runSave.ts SavedRun), kept at every boundary between the run screens
   * so a run left when the app closed goes on at the next launch (통합 할 일 10). Read only through
   * runSave.ts savedRun, which leaves out a run the pack cannot play: the save's own check does not
   * look at it, so a broken one never makes the save unreadable. Optional; absent means none (no save
   * version change: an older build ignores it). finishRun takes it out.
   */
  run?: unknown;
};

/**
 * One hunt's record in the save, by the id of the run that was played (a rematch keeps its own).
 * Every key is optional, so later builds can add their own and a build that does not know a key
 * keeps the save readable (save.ts isHunt checks `lost` alone). finishRun (core/run.ts) keeps it.
 * - `lost`: runs of this hunt lost in a row (after at least one battle) since it was last won.
 * - `clears`: runs of this hunt won (통합 할 일 15; spec 2026-12-30-hunt-records-design §1).
 * - `best`: the fewest rounds, all battles together, of a won run that counted them.
 * - `medals`: the ids of the medals ever earned on it (core/grade.ts Medal), in medal order.
 * Read the last three through core/records.ts huntRecord, which takes a wrong type for none.
 * @example lostInRow(p, 'ch1_mujin') // p.hunts?.ch1_mujin?.lost ?? 0
 */
export type HuntRecord = { lost?: number; clears?: number; best?: number; medals?: string[] };

/** How many runs of hunt `runId` were lost in a row (HuntRecord.lost); 0 with no record. */
export function lostInRow(p: Progress, runId: string): number {
  return p.hunts?.[runId]?.lost ?? 0;
}

/** A character's base stats: the stats a join condition is judged on when the caller gives none. */
const baseStatsOf = (pack: ContentPack) => (char: string): StatBlock =>
  pack.characters[char]?.base ?? { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, reflect: 0 };

/**
 * The pack's characters (pack order) whose `joins` conditions are all met; one with none has
 * always joined. `stats` supplies effective stats for a `stat` condition, as the chapter's
 * conditions get them; it defaults to each character's base stats.
 * @example joinedIds(pack, progress) // ['taeho', 'ijun'] on a new game
 */
export function joinedIds(pack: ContentPack, p: Progress, stats: (char: string) => StatBlock = baseStatsOf(pack)): string[] {
  return Object.values(pack.characters)
    .filter((c) => (c.joins ?? []).every((j) => conditionMet(j, p, stats)))
    .map((c) => c.id);
}

/**
 * Progress with every character who has joined (joinedIds) and is not yet on the roster appended,
 * each with 0 affection and exp and the first open outfit. Never removes a roster member; returns
 * `p` itself when nobody is new.
 * @example commitProgress(this, withJoined(completeScene(p, scene), pack))
 */
export function withJoined(p: Progress, pack: ContentPack, stats?: (char: string) => StatBlock): Progress {
  const fresh = joinedIds(pack, p, stats).filter((id) => !p.roster.includes(id));
  if (fresh.length === 0) return p;
  const out = structuredClone(p);
  for (const id of fresh) {
    out.roster.push(id);
    out.affection[id] ??= 0;
    out.exp[id] ??= 0;
    const open = pack.characters[id].outfits.find((o) => o.requires.length === 0);
    if (open) out.outfit[id] ??= open.id;
  }
  return out;
}

/**
 * Fresh progress for a new game. Roster is the characters that have joined (joinedIds), party is
 * the first `partyMax` of them, `affection`/`exp` hold an explicit 0 per roster character, and each
 * outfit is the first with no requirements.
 */
export function newProgress(pack: ContentPack, tuning: Tuning = defaultTuning): Progress {
  const p: Progress = {
    version: PROGRESS_VERSION,
    chapter: tuning.startChapter,
    questsDone: [],
    flags: [],
    seenScenes: [],
    affection: {},
    upgradeLevels: {},
    sceneBonuses: {},
    outfit: {},
    party: [],
    roster: [],
    exp: {},
    currency: 0,
    playerName: '',
    fatigue: {},
    careLeft: tuning.careMax,
  };
  const roster = joinedIds(pack, p);
  p.roster = roster;
  p.party = roster.slice(0, tuning.partyMax);
  for (const id of roster) {
    p.affection[id] = 0;
    p.exp[id] = 0;
    const open = pack.characters[id].outfits.find((o) => o.requires.length === 0);
    if (open) p.outfit[id] = open.id;
  }
  return p;
}

/**
 * Applies a scene's `onComplete` without mutating `p`: marks it seen, sums
 * `statBonus` mods per stat, appends new flags, adds the affection delta.
 * A scene already seen returns `p` unchanged (same object).
 */
export function completeScene(p: Progress, scene: SceneDef): Progress {
  if (p.seenScenes.includes(scene.id)) return p;
  const out = structuredClone(p);
  out.seenScenes.push(scene.id);
  const { statBonus, setFlags, affection } = scene.onComplete;
  if (statBonus) {
    const cur = (out.sceneBonuses[statBonus.char] ??= {});
    for (const [k, v] of Object.entries(statBonus.mods) as [keyof StatBlock, number][]) {
      cur[k] = (cur[k] ?? 0) + v;
    }
  }
  for (const f of setFlags ?? []) if (!out.flags.includes(f)) out.flags.push(f);
  if (affection) out.affection[affection.char] = (out.affection[affection.char] ?? 0) + affection.delta;
  return out;
}

/**
 * Adds `delta` affection to one character without mutating `p` (a missing entry counts as 0).
 * Care (core/care.ts) uses it.
 */
export function addAffection(p: Progress, char: string, delta: number): Progress {
  return { ...p, affection: { ...p.affection, [char]: (p.affection[char] ?? 0) + delta } };
}

/**
 * The name entry's rule: the input trimmed, or null when that is empty or longer than `max`
 * UTF-16 code units (`string.length`, as the global constraints count text).
 * @example normalizePlayerName('  한결 ', tuning.playerNameMax) // '한결'
 */
export function normalizePlayerName(raw: string, max: number): string | null {
  const name = raw.trim();
  return name.length === 0 || name.length > max ? null : name;
}
