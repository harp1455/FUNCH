// What every scene shares, kept in the game's registry under 'ctx' (BootScene puts it there):
// the merged content pack, the player's progress, the save store, the theme and tuning, the
// seeded random stream, and the clock season events are timed by.
// Scenes read it with getCtx() and change progress only through commitProgress(), which swaps
// the registry copy and saves — a failed save is logged once, shown by the save notice and
// retried, and play goes on.
import type * as Phaser from 'phaser';
import type { ContentApply } from '../core/contentApply';
import type { AppOffers } from '../core/updateWatch';
import { advanceChapter } from '../core/chapter';
import { withJoined, type Progress } from '../core/progress';
import { savedRun, withRun, type SavedRun } from '../core/runSave';
import type { KeyValueStore } from '../core/save';
import { SETTINGS_KEY, applySettings, type Settings } from '../core/settings';
import { effectiveStats } from '../core/stats';
import type { Tuning } from '../core/tuning';
import type { ContentPack, StatBlock } from '../core/types';
import type { Updater } from '../platform/appUpdate';
import type { SoundPlayer } from '../platform/sound';
import type { SaveNoticeState } from '../platform/saveNotice';
import type { BulletinFeed } from '../platform/bulletinFeed';
import type { ServerClock } from '../platform/serverClock';
import type { Theme } from '../ui/theme';

/** The registry key of the GameCtx. */
export const CTX_KEY = 'ctx';

/** The bundled and installed pictures only a story shows: their keys, known since boot, and a way to read some of them. */
export type StoryArt = {
  keys: readonly string[];
  /** The URLs of `keys`, by key, read (and checked) now; one that cannot be read is warned about and left out. Never rejects. */
  read(keys: readonly string[]): Promise<Record<string, string>>;
};

/** The state every scene shares. Replaced whole (never mutated) when progress changes. */
export type GameCtx = {
  /** The base pack merged with the installed pack (R10/R20). */
  pack: ContentPack;
  /** The player's progress as of the last commit. */
  progress: Progress;
  /** Where the save lives (localStorage on the web, Preferences on Android). */
  store: KeyValueStore;
  /** Operator notices, separate from the playable season events. */
  board: BulletinFeed;
  /**
   * Writes a progress to `store` in call order; resolves false (never rejects) when it fails, and
   * then writes the newest progress again until it works (core/save.ts createSaver).
   */
  save: (p: Progress) => Promise<boolean>;
  theme: Theme;
  /** The tuning the game plays with: config's, with the player's settings applied (applySettings). */
  tuning: Tuning;
  /** config's tuning before the settings. */
  baseTuning: Tuning;
  /** The player's settings (메뉴 › 설정), stored under SETTINGS_KEY in `store`. */
  settings: Settings;
  /** Use temporary settings without overwriting unreadable preferences this launch. */
  settingsUnreadable?: boolean;
  /** The player's honorific, config meta.playerTitle (R24) — what a script's `{{title}}` becomes. */
  playerTitle: string;
  /** config meta.appVersion, shown on the title. */
  appVersion: string;
  /** True when the save could not be read at boot: it was backed up and a new game started. */
  recovered: boolean;
  /**
   * True when the stored save is still the only copy (it could not be read, or not backed up):
   * `save` never writes this launch, so it is not overwritten (G-01). Implies `recovered`.
   */
  saveLocked: boolean;
  /**
   * How saving stands now: 'locked' (saveLocked), 'failing' while writes fail and are tried again
   * (G-02, the notice at the top), else null. The quit card says so before 끝내기.
   */
  saveTrouble: () => SaveNoticeState | null;
  /**
   * The game's seed (core/seed.ts chooseSeed, R30): the address's ?seed=<n>, else data/config.json
   * `seed`, else (config seed 0, as shipped) a fresh one drawn at boot. Shown as window.game.state.seed.
   */
  seed: number;
  /**
   * The one seeded random stream (core/rng.ts, from `seed`) every game rule draws from — run
   * starts, battles, augment offers. Never Math.random; the same seed and the same play repeat.
   */
  rng: () => number;
  /**
   * The app (APK) update (src/core/appUpdate.ts): what BootScene's repeated checks found
   * (src/core/updateWatch.ts), what drives the download and install, and latest.json's address
   * (config meta.appUpdateUrl). Null on the web, where there is no updater, and when that address is ''.
   */
  appUpdate: { offers: AppOffers; updater: Updater; url: string } | null;
  /**
   * A content release the background update installed this launch, waiting for a safe screen
   * (title, lobby) to show it: saves, then reloads the page once (src/core/contentApply.ts,
   * scenes/contentWatch.ts).
   */
  content: ContentApply;
  /** The pictures only stories show (ui/storyArt.ts isStoryPicture): StoryScene reads those its script needs as it opens. */
  storyArt: StoryArt;
  /**
   * The game's one sound player (platform/sound.ts, 통합 할 일 13): music and effects from the
   * installed pack at the 소리 setting. Kept by reference across context replacements; a screen asks
   * for its music on entry (scenes/screenMusic.ts). Silent, with no device, while no sound is installed.
   */
  sound: SoundPlayer;
  /**
   * The time season events go by (platform/serverClock.ts): `clock.now()` is ms since the epoch,
   * the device's clock checked against the content server's HTTP Date (core/clock.ts), so setting
   * the phone's clock back does not reopen a season. Every screen passes it as core/events.ts
   * `now`; never Date.now() for an event. A check pins it with window.__funchNow (src/env.d.ts).
   * @example eventPhase(ev, ctx.clock.now())
   */
  clock: ServerClock;
  /**
   * 메뉴 › 데이터 초기화: wipes the save and the records kept beside it (src/platform/resetData.ts
   * RESET_KEYS; settings, the 19+ answer and fetched content stay) once saving has stopped (the
   * saver's seal: no write, queued or retried, lands after the wipe), then reloads the page, so the
   * game starts again from Boot as a new game. Resolves false (never rejects) when it could not, and
   * then nothing reloads, saving starts again and the game goes on as it was.
   */
  resetData: () => Promise<boolean>;
};

/** A summary of progress for window.game.state (plain data, copied). */
export type ProgressSummary = {
  playerName: string;
  chapter: string;
  currency: number;
  party: string[];
  affection: Record<string, number>;
  questsDone: string[];
  seenScenes: string[];
  flags: string[];
  /** Who has joined, 히트 (fatigue) by character and the care chances left. */
  roster: string[];
  fatigue: Record<string, number>;
  careLeft: number;
  sceneBonuses: Progress['sceneBonuses'];
  /** The hunt in progress the save keeps (core/runSave.ts savedRun): its run id, battle index and status; null for none. */
  run: { runId: string; index: number; status: string } | null;
};

/**
 * The shared context. Throws when Boot has not run yet (a programming error: every scene is
 * started by Boot or by another scene after it).
 * @example const { pack, progress, theme } = getCtx(this);
 */
export function getCtx(scene: Phaser.Scene): GameCtx {
  const ctx = scene.registry.get(CTX_KEY) as GameCtx | undefined;
  if (!ctx) throw new Error('ctx: BootScene has not put the game context in the registry');
  return ctx;
}

/**
 * The registry key under which commitProgress leaves the chapter move a commit made, as
 * ChapterOpened, until the lobby shows its chapter-open card once and takes it away (spec
 * 2026-12-26-chapter-advance-design §4). The registry lives as long as the page, so a reload never
 * shows the card again.
 */
export const CHAPTER_OPENED_KEY = 'chapterOpened';

/** A chapter move: the chapter the player left and the one he is in now (chapter ids). */
export type ChapterOpened = { from: string; to: string };

/**
 * Makes `next` the current progress and saves it. Returns the save's promise (false when the
 * write failed; the game keeps going either way, and the first failure is warned on the console).
 * Every member who has joined goes on the roster (withJoined), then the chapter moves on when the
 * one the player is in is finished (core/chapter.ts advanceChapter); a move is left in the registry
 * under CHAPTER_OPENED_KEY for the lobby (a second move before the lobby keeps the first `from`).
 * @example void commitProgress(this, calmOverheat(ctx.progress, 'taeho', ctx.tuning));
 */
export function commitProgress(scene: Phaser.Scene, next: Progress): Promise<boolean> {
  const ctx = getCtx(scene);
  const joined = withJoined(next, ctx.pack, (char: string) => effectiveStats(char, next, ctx.pack));
  const progress = advanceChapter(ctx.pack, joined, (char: string) => effectiveStats(char, joined, ctx.pack));
  if (progress.chapter !== joined.chapter) {
    const before = scene.registry.get(CHAPTER_OPENED_KEY) as ChapterOpened | undefined;
    scene.registry.set(CHAPTER_OPENED_KEY, { from: before?.from ?? joined.chapter, to: progress.chapter } satisfies ChapterOpened);
  }
  scene.registry.set(CTX_KEY, { ...ctx, progress });
  return ctx.save(progress);
}

/**
 * Keeps the run in progress in the save (core/runSave.ts withRun), or takes it out (null), and writes
 * it; nothing else in progress changes (no roster or chapter step, unlike commitProgress). Taking out
 * a run the save does not keep writes nothing. Resolves as commitProgress does.
 * @example void commitRun(this, { rs, auto: false, fast: false, dealt: {} });
 */
export function commitRun(scene: Phaser.Scene, run: SavedRun | null): Promise<boolean> {
  const ctx = getCtx(scene);
  if (run === null && ctx.progress.run === undefined) return Promise.resolve(true);
  const progress = withRun(ctx.progress, run);
  scene.registry.set(CTX_KEY, { ...ctx, progress });
  return ctx.save(progress);
}

/**
 * Makes `next` the player's settings: the context's tuning follows at once (screens built after this
 * read it; an open dialogue window takes it through DialogueBox.setTuning), the sound player takes
 * the 소리 step, and the settings are stored. A failed write is only warned: the settings still hold
 * for this launch.
 * @example commitSettings(this, { ...ctx.settings, textSpeed: 'fast' });
 */
export function commitSettings(scene: Phaser.Scene, next: Settings): Tuning {
  const ctx = getCtx(scene);
  const tuning = applySettings(ctx.baseTuning, next);
  scene.registry.set(CTX_KEY, { ...ctx, settings: next, tuning });
  ctx.sound.setLevel(next.sound);
  if (ctx.settingsUnreadable) return tuning;
  void ctx.store.set(SETTINGS_KEY, JSON.stringify(next)).catch((e: unknown) => console.warn('settings: could not store them', e));
  return tuning;
}

/**
 * A character's effective stats for condition checks, bound to the context's progress and pack.
 * @example evaluate(scene.requires, ctx.progress, statsOf(ctx))
 */
export function statsOf(ctx: GameCtx): (char: string) => StatBlock {
  return (char) => effectiveStats(char, ctx.progress, ctx.pack);
}

/**
 * The seed this launch plays with (window.game.state.seed), or null before Boot has finished.
 * A check reads it to replay a launch: open the game again with ?seed=<it>.
 * @example const seed = seedOf(game.registry);
 */
export function seedOf(registry: Phaser.Data.DataManager): number | null {
  return (registry.get(CTX_KEY) as GameCtx | undefined)?.seed ?? null;
}

/** The progress summary window.game.state shows, or null before Boot has finished. */
export function progressSummary(registry: Phaser.Data.DataManager): ProgressSummary | null {
  const ctx = registry.get(CTX_KEY) as GameCtx | undefined;
  if (!ctx) return null;
  const p = ctx.progress;
  return {
    playerName: p.playerName, chapter: p.chapter, currency: p.currency, party: [...p.party],
    affection: { ...p.affection }, questsDone: [...p.questsDone], seenScenes: [...p.seenScenes],
    flags: [...p.flags], sceneBonuses: structuredClone(p.sceneBonuses),
    roster: [...p.roster], fatigue: { ...p.fatigue }, careLeft: p.careLeft,
    run: ((r) => (r ? { runId: r.rs.runId, index: r.rs.index, status: r.rs.status } : null))(savedRun(p, ctx.pack, ctx.tuning)),
  };
}
