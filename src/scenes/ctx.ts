// What every scene shares, kept in the game's registry under 'ctx' (BootScene puts it there):
// the merged content pack, the player's progress, the save store, the theme and tuning, and the
// seeded random stream.
// Scenes read it with getCtx() and change progress only through commitProgress(), which swaps
// the registry copy and saves — a failed save is logged once, shown by the save notice and
// retried, and play goes on.
import type * as Phaser from 'phaser';
import type { ContentApply } from '../core/contentApply';
import type { AppOffers } from '../core/updateWatch';
import { withJoined, type Progress } from '../core/progress';
import type { KeyValueStore } from '../core/save';
import { effectiveStats } from '../core/stats';
import type { Tuning } from '../core/tuning';
import type { ContentPack, StatBlock } from '../core/types';
import type { Updater } from '../platform/appUpdate';
import type { Theme } from '../ui/theme';

/** The registry key of the GameCtx. */
export const CTX_KEY = 'ctx';

/** The state every scene shares. Replaced whole (never mutated) when progress changes. */
export type GameCtx = {
  /** The base pack merged with the installed pack (R10/R20). */
  pack: ContentPack;
  /** The player's progress as of the last commit. */
  progress: Progress;
  /** Where the save lives (localStorage on the web, Preferences on Android). */
  store: KeyValueStore;
  /**
   * Writes a progress to `store` in call order; resolves false (never rejects) when it fails, and
   * then writes the newest progress again until it works (core/save.ts createSaver).
   */
  save: (p: Progress) => Promise<boolean>;
  theme: Theme;
  tuning: Tuning;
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
  sceneBonuses: Progress['sceneBonuses'];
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
 * Makes `next` the current progress and saves it. Returns the save's promise (false when the
 * write failed; the game keeps going either way, and the first failure is warned on the console).
 * @example void commitProgress(this, addAffection(ctx.progress, 'taeho', ctx.tuning.talkAffection));
 */
export function commitProgress(scene: Phaser.Scene, next: Progress): Promise<boolean> {
  const ctx = getCtx(scene);
  const stats = (char: string) => effectiveStats(char, next, ctx.pack);
  const progress = withJoined(next, ctx.pack, stats);
  scene.registry.set(CTX_KEY, { ...ctx, progress });
  return ctx.save(progress);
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
  };
}
