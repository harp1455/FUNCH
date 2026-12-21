// Showing a content release in the launch that downloaded it (docs/handoff/06-distribution.md §5).
// Boot's background update installs a new release; this holds it as pending until a safe screen
// (the title or the lobby with nothing open) asks to apply it. Applying saves, then reloads the
// page once: Boot then reads the new pack and pictures exactly as at any launch, and the save is
// read back from storage, so nothing is lost. The applied release is remembered for the browser
// session (sessionStorage), so a check after the reload never reloads for it again, and a note
// is left for the reloaded game to say the content changed and come back to the same screen.
// Pure apart from its injected dependencies: no Phaser, no DOM.

/** Session key: the release the page last reloaded for (no second reload for it). */
export const APPLIED_KEY = 'funch.contentApplied';
/** Session key: the release to announce once after the reload. */
export const NOTE_KEY = 'funch.contentNote';
/** Session key: the screen the reload was asked from, where the reloaded game comes back to. */
export const RESUME_KEY = 'funch.contentResume';

/** What the reloaded game reads once: the release it was reloaded for and the screen to come back to. */
export type ContentNote = { version: string; resume: string | null };

/** The part of sessionStorage this uses. */
export type SessionStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A release waiting to be shown, and how to show it. */
export type ContentApply = {
  /** The installed release not yet shown, or null. */
  readonly pending: string | null;
  /** Boot calls this when the update installed release `version`. */
  installed(version: string): void;
  /** Calls `cb` whenever `pending` changes; returns the function that stops it. */
  onChange(cb: () => void): () => void;
  /**
   * Shows the pending release: saves, then reloads the page, which comes back to `resume` (the
   * screen asking). Resolves false and does nothing when nothing is pending, a reload is already
   * under way, there is no session store, or the game cannot save right now (then the release
   * shows at the next launch, as before).
   */
  apply(resume: string): Promise<boolean>;
  /** The release a reload was made for and the screen to come back to, once (then null). */
  takeNote(): ContentNote | null;
};

/**
 * Makes the content applier. `reload` reloads the page, `flush` waits for queued save writes,
 * `canReload` says whether progress can be saved now (false when writes fail or this launch
 * never saves).
 * @example createContentApply({ session: sessionStorage, reload: () => location.reload(), flush: () => save.flush(), canReload: () => !saveFailing })
 */
export function createContentApply(deps: {
  session: SessionStore | null;
  reload: () => void;
  flush: () => Promise<void>;
  canReload: () => boolean;
}): ContentApply {
  const { session } = deps;
  let pending: string | null = null;
  let applying = false;
  const listeners = new Set<() => void>();
  const read = (key: string): string | null => {
    try {
      return session?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  return {
    get pending() {
      return pending;
    },
    installed(version) {
      if (read(APPLIED_KEY) === version || pending === version) return;
      pending = version;
      for (const cb of [...listeners]) cb();
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async apply(resume) {
      if (pending === null || applying || session === null || !deps.canReload()) return false;
      const version = pending;
      try {
        session.setItem(APPLIED_KEY, version);
        session.setItem(NOTE_KEY, version);
        session.setItem(RESUME_KEY, resume);
      } catch {
        return false;
      }
      applying = true;
      await deps.flush().catch(() => undefined);
      if (!deps.canReload()) {
        // A write failed while saving: stay (a later safe moment tries again, else the next launch shows it).
        try {
          session.removeItem(APPLIED_KEY);
          session.removeItem(NOTE_KEY);
          session.removeItem(RESUME_KEY);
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
  };
}
