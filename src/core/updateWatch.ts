// Checking for updates while the game runs (docs/handoff/06-distribution.md §5, 05-app-update.md):
// the content release and the app (APK) are checked at launch, then again every few minutes and
// when the player comes back to the game, so a release published while the game is open (by the
// script editor's 수정 완료, for one) reaches it without a restart. Showing what was found keeps
// the launch rules: a release is applied on the title or the lobby only (src/core/contentApply.ts),
// an APK build is offered there once.
// Pure apart from its injected clock, timer and storage: no Phaser, no DOM.
import type { UpdateOffer } from './appUpdate';
import type { SessionStore } from './contentApply';
import type { UpdateResult } from './update';

/** A task repeated in the background. */
export type Repeater = {
  /** The player is back in the game: run now unless the last run started less than gapMs ago. */
  poke(): void;
  /** No more runs. */
  stop(): void;
};

/**
 * Runs `task` at once, then every `everyMs`, and on poke() once `gapMs` has passed since the last
 * run started; never two runs at once, and a run that throws does not stop the next ones.
 * `every(fn, ms)` starts an interval and returns what stops it.
 * @example repeatTask({ task: checkContent, everyMs: 120_000, gapMs: 30_000, now: Date.now, every: (f, ms) => { const id = setInterval(f, ms); return () => clearInterval(id); } })
 */
export function repeatTask(o: {
  task: () => Promise<void>;
  everyMs: number;
  gapMs: number;
  now: () => number;
  every: (fn: () => void, ms: number) => () => void;
}): Repeater {
  let running = false, stopped = false, last = 0;
  const run = (): void => {
    if (running || stopped) return;
    running = true;
    last = o.now();
    let p: Promise<void>;
    try {
      p = o.task();
    } catch {
      p = Promise.resolve();
    }
    void p.catch(() => undefined).then(() => { running = false; });
  };
  const stopEvery = o.every(run, o.everyMs);
  run();
  return {
    poke() {
      if (o.now() - last >= o.gapMs) run();
    },
    stop() {
      stopped = true;
      stopEvery();
    },
  };
}

/** The releases this launch failed to install, so a broken one is not downloaded over and over. */
export type ReleaseTries = {
  /** Whether release `version` may be downloaded again. */
  allowed(version: string): boolean;
  /** Release `version` failed: 'failed' (a download or a file check) counts a try; 'invalid' (the game could not boot with its pack) ends them. */
  failed(version: string, result: Extract<UpdateResult, 'failed' | 'invalid'>): void;
};

/**
 * Remembers failed releases for this launch: one that failed to download is tried again up to
 * `maxTries` times in all; one whose pack the game would not boot with is never tried again.
 * @example const tries = releaseTries(3); if (tries.allowed(v)) …; tries.failed(v, 'failed');
 */
export function releaseTries(maxTries: number): ReleaseTries {
  const counts = new Map<string, number>();
  return {
    allowed: version => (counts.get(version) ?? 0) < maxTries,
    failed(version, result) {
      counts.set(version, result === 'invalid' ? maxTries : (counts.get(version) ?? 0) + 1);
    },
  };
}

/** Session key: the newest APK build already offered (not offered again after a reload of the page). */
export const OFFERED_KEY = 'funch.apkOffered';

/** What the app (APK) checks found, for the title and the lobby to offer. */
export type AppOffers = {
  /** Whether any check has answered yet. */
  readonly checked: boolean;
  /** Whether a build not yet offered is waiting. */
  readonly waiting: boolean;
  /** A check's answer: an offer of a newer build, or null (nothing newer, or the check failed). */
  set(offer: UpdateOffer | null): void;
  /** Calls `cb` after every answer; returns the function that stops it. */
  onChange(cb: () => void): () => void;
  /** The waiting offer, once: it counts as offered from then on (also after a reload of the page). */
  take(): UpdateOffer | null;
};

/**
 * Keeps the newest offer the checks found and hands each build out once per session (a reload of
 * the page, e.g. for a content release, does not offer it again; a newer build is offered anew).
 * A check that finds nothing keeps the last offer.
 * @example const offers = createAppOffers(sessionStorage); offers.set(await checkForUpdate(c)); offers.take();
 */
export function createAppOffers(session: SessionStore | null): AppOffers {
  let checked = false;
  let offer: UpdateOffer | null = null;
  const listeners = new Set<() => void>();
  const offered = (): number => {
    try {
      return Number(session?.getItem(OFFERED_KEY) ?? 0) || 0;
    } catch {
      return 0;
    }
  };
  let shown = offered();
  return {
    get checked() { return checked; },
    get waiting() { return offer !== null && offer.latest.build > shown; },
    set(next) {
      checked = true;
      if (next && (!offer || next.latest.build > offer.latest.build)) offer = next;
      for (const cb of [...listeners]) cb();
    },
    onChange(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    take() {
      if (!this.waiting || !offer) return null;
      shown = offer.latest.build;
      try {
        session?.setItem(OFFERED_KEY, String(shown));
      } catch {
        /* offered again after a reload at worst */
      }
      return offer;
    },
  };
}
