// What the game does about a content release found while it runs (docs/handoff/06-distribution.md §5).
// The background check only reads the server's list and tells this state what it found. Fetching
// and writing happen on the title or the lobby only (src/scenes/contentWatch.ts looks at `due`):
// a release under the asking size is fetched quietly, a larger one is asked about first, and a
// fetched release is "staged": Boot swaps it in at the next start (src/core/update.ts commitStaged),
// so the files a running game reads never change under it. The page reloads only when the player
// picks 지금 적용: the save is written first, and a note is left for the reloaded game to say the
// content changed and come back to the same screen. A release the player put off is left alone
// for the browser session (sessionStorage), one that keeps failing is given up for the launch.
// Pure apart from its injected dependencies: no Phaser, no DOM.

import type { StageResult } from './update';

/** Session key: the release the player put off (not asked about again in this session). */
export const ASKED_KEY = 'funch.contentAsked';
/** Session key: the release to announce once after the reload. */
export const NOTE_KEY = 'funch.contentNote';
/** Session key: the screen the reload was asked from, where the reloaded game comes back to. */
export const RESUME_KEY = 'funch.contentResume';

/** What the reloaded game reads once: the release it was reloaded for and the screen to come back to. */
export type ContentNote = { version: string; resume: string | null };

/** The part of sessionStorage this uses. */
export type SessionStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A release on the server that is not on the device yet: its version and what is left to fetch. */
export type ContentOffer = { version: string; bytes: number; count: number };

/** How fetching a release ended: staged for the next start, or not (src/core/update.ts stageUpdate). */
export type { StageResult };

/**
 * Fetches and stages one release (src/core/update.ts stageUpdate, bound to that release by the
 * check that found it). It reports the bytes fetched so far and stops between files once
 * `cancelled()` is true.
 */
export type StageRun = (o: {
  onProgress: (done: number, total: number) => void;
  cancelled: () => boolean;
}) => Promise<StageResult>;

/** What a safe screen should do now: ask before a large fetch, fetch quietly, ask to apply, or nothing. */
export type ContentDue = 'offer' | 'fetch' | 'ready' | null;

/** The session's state of content releases, and what can be done about them. */
export type ContentApply = {
  /** A release on the server not fetched yet, or null. */
  readonly available: ContentOffer | null;
  /** The release staged for the next start, or null. */
  readonly pending: string | null;
  /** Whether a release is being fetched now. */
  readonly downloading: boolean;
  /**
   * What a safe screen should do now. A newer release is dealt with before the staged one is asked
   * about, so the player is asked once: 'offer' when what is left to fetch is `askBytes` or more,
   * 'fetch' when it is less; then 'ready' for a staged release not yet answered. Null while a
   * fetch runs, after a failed fetch until the next check finds the release again, and for a
   * release the player put off.
   */
  readonly due: ContentDue;
  /** A check found release `offer` on the server; `run` fetches and stages it. Ignored while a fetch runs, for the staged release and for one given up. */
  found(offer: ContentOffer, run: StageRun): void;
  /** Release `version` is staged (a check found it so, or the first-run screen staged it). */
  staged(version: string): void;
  /**
   * Fetches the available release. One fetch at a time: a second call joins the first. A fetch
   * that fails counts a try (after `maxTries` the release is given up for this launch), an
   * 'invalid' one gives it up at once. Resolves 'cancelled' when there is nothing to fetch.
   */
  download(onProgress?: (done: number, total: number) => void): Promise<StageResult>;
  /** Stops the fetch between files and puts the release off for the session. */
  cancel(): void;
  /**
   * 나중에, 다음에 켤 때: no more questions in this session about `version`, or without one about
   * the available and the staged release. A staged release is still swapped in at the next start.
   */
  later(version?: string): void;
  /** Whether the player put release `version` off in this session (the first-run screen then does not ask again after a reload). */
  putOff(version: string): boolean;
  /**
   * 지금 적용: saves, then reloads the page, which comes back to `resume` (the screen asking).
   * Resolves false and does nothing when nothing is staged, a reload is already under way, or the
   * game cannot save right now (then the release is applied at the next launch).
   */
  apply(resume: string): Promise<boolean>;
  /** The release a reload was made for and the screen to come back to, once (then null). */
  takeNote(): ContentNote | null;
  /** Calls `cb` whenever any of the above changes; returns the function that stops it. */
  onChange(cb: () => void): () => void;
};

/**
 * Makes the session's content state. `reload` reloads the page, `flush` waits for queued save
 * writes, `canReload` says whether progress can be saved now (false when writes fail or this
 * launch never saves), `askBytes` is the size from which a fetch is asked about first (config
 * contentAskBytes) and `maxTries` how often one release may fail to download in a launch.
 * @example createContentApply({ session: sessionStorage, reload: () => location.reload(), flush: () => save.flush(), canReload: () => !saveFailing, askBytes: tuning.contentAskBytes, maxTries: 3 })
 */
export function createContentApply(deps: {
  session: SessionStore | null;
  reload: () => void;
  flush: () => Promise<void>;
  canReload: () => boolean;
  askBytes: number;
  maxTries: number;
}): ContentApply {
  const { session } = deps;
  let available: ContentOffer | null = null;
  let run: StageRun | null = null;
  let pending: string | null = null;
  let fetching: Promise<StageResult> | null = null;
  let cancelled = false;
  // After a failed fetch: nothing is due until the next check finds the release again.
  let resting = false;
  let applying = false;
  const tries = new Map<string, number>();
  const listeners = new Set<() => void>();
  const read = (key: string): string | null => {
    try {
      return session?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const putOff = new Set<string>();
  const asked = read(ASKED_KEY);
  if (asked !== null) putOff.add(asked);
  const changed = (): void => {
    for (const cb of [...listeners]) cb();
  };
  const givenUp = (version: string): boolean => (tries.get(version) ?? 0) >= deps.maxTries;
  const silence = (version: string): void => {
    putOff.add(version);
    try {
      session?.setItem(ASKED_KEY, version);
    } catch {
      /* asked again after a reload of the page at worst */
    }
  };

  return {
    get available() {
      return available;
    },
    get pending() {
      return pending;
    },
    get downloading() {
      return fetching !== null;
    },
    get due() {
      if (fetching !== null) return null;
      if (available !== null && !resting && !putOff.has(available.version)) {
        return available.bytes >= deps.askBytes ? 'offer' : 'fetch';
      }
      return pending !== null && !putOff.has(pending) ? 'ready' : null;
    },
    found(offer, stage) {
      if (fetching !== null || offer.version === pending || givenUp(offer.version)) return;
      available = offer;
      run = stage;
      resting = false;
      changed();
    },
    staged(version) {
      if (pending === version) return;
      pending = version;
      if (available?.version === version) {
        available = null;
        run = null;
      }
      changed();
    },
    download(onProgress) {
      if (fetching !== null) return fetching;
      if (available === null || run === null) return Promise.resolve('cancelled');
      const { version } = available;
      const stage = run;
      cancelled = false;
      const job = (async (): Promise<StageResult> => {
        let result: StageResult;
        try {
          result = await stage({ onProgress: (done, total) => onProgress?.(done, total), cancelled: () => cancelled });
        } catch {
          result = 'failed';
        }
        fetching = null;
        if (result === 'staged') {
          pending = version;
          available = null;
          run = null;
        } else if (result === 'failed' || result === 'invalid') {
          tries.set(version, result === 'invalid' ? deps.maxTries : (tries.get(version) ?? 0) + 1);
          resting = true;
          if (givenUp(version)) {
            available = null;
            run = null;
          }
        }
        changed();
        return result;
      })();
      fetching = job;
      changed();
      return job;
    },
    cancel() {
      if (fetching === null || available === null) return;
      cancelled = true;
      silence(available.version);
    },
    later(version) {
      if (version !== undefined) silence(version);
      else {
        if (pending !== null) silence(pending);
        if (available !== null) silence(available.version);
      }
      changed();
    },
    putOff(version) {
      return putOff.has(version);
    },
    async apply(resume) {
      if (pending === null || applying || !deps.canReload()) return false;
      const version = pending;
      try {
        session?.setItem(NOTE_KEY, version);
        session?.setItem(RESUME_KEY, resume);
      } catch {
        /* the reloaded game then starts on the title without the note */
      }
      applying = true;
      await deps.flush().catch(() => undefined);
      if (!deps.canReload()) {
        // A write failed while saving: stay. The release is applied at the next launch.
        try {
          session?.removeItem(NOTE_KEY);
          session?.removeItem(RESUME_KEY);
        } catch {
          /* nothing to undo */
        }
        applying = false;
        return false;
      }
      deps.reload();
      return true;
    },
    takeNote() {
      const version = read(NOTE_KEY);
      if (version === null) return null;
      const resume = read(RESUME_KEY);
      try {
        session?.removeItem(NOTE_KEY);
        session?.removeItem(RESUME_KEY);
      } catch {
        /* the note shows again next load at worst */
      }
      return { version, resume };
    },
    onChange(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
  };
}
