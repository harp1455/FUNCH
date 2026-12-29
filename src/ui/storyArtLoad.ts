// A story's wait for its own pictures (backgrounds and CGs; spec 2026-12-26-first-run §3.8).
// They are read from the device and made textures as the story opens (StoryScene), and a slow phone
// can take longer than one short wait. So the wait has two rounds:
//   first   every picture is read, then loaded, for at most `timeoutMs`. The round ends as soon as
//           nothing is left to wait for.
//   again   only when a picture has not come, and for at most `retryMs` more: what is still being
//           read or loaded is waited for, never started again (a second read of a slow picture
//           would only make the phone slower), and what failed (it could not be read, or its bytes
//           did not become a picture) is read once more. A picture is read twice at most.
// After that the story starts with what stands in for a picture that did not come, and the warning
// names it. Reading, loading, the textures and the clock are passed in, so this runs in Node
// without Phaser (tests/unit/ui/storyArtLoad.test.ts).
import type { ArtLoadResult } from './artLoad';

/** The clock a wait is timed by. */
export type ArtClock = {
  /** The time in ms. */
  now(): number;
  /** Calls `fn` once `ms` have passed; the function it returns calls that off. */
  after(ms: number, fn: () => void): () => void;
};

/**
 * The page's own clock: performance.now (it never jumps when the device sets its time) and
 * setTimeout. The pictures come from the device at its own pace, so the wait is on the wall clock,
 * not on the scene's (which stands still under ?manual=1).
 * @example loadStoryArt({ ...opts, clock: wallClock })
 */
export const wallClock: ArtClock = {
  now: () => performance.now(),
  after: (ms, fn) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

/** What loadStoryArt works with. */
export type StoryArtOptions = {
  /** The pictures the story needs that are not textures yet. */
  keys: readonly string[];
  /** Reads some of them: key to address, one that cannot be read left out (ctx.storyArt.read). */
  read(keys: readonly string[]): Promise<Record<string, string>>;
  /** Makes `files` textures, waited on at most `waitMs` (ui/artLoad.ts loadArt on the scene's loader). */
  load(files: Record<string, string>, waitMs: number): Promise<ArtLoadResult>;
  /** True once `key` is a texture. */
  has(key: string): boolean;
  /** The first wait (config storyArtTimeoutMs). */
  timeoutMs: number;
  /** The further wait of the second round (config storyArtRetryMs); 0 for none. */
  retryMs: number;
  clock: ArtClock;
  /** Where the pictures that did not come are named (console.warn in the game). */
  warn(...args: unknown[]): void;
  /** Called once, as the second round begins. */
  onRetry?(): void;
  /**
   * Called with each address read that is not loaded: its picture was already a texture, or the
   * read came back once the wait was over (URL.revokeObjectURL, so the bytes behind it are let go).
   */
  drop?(url: string): void;
};

/** How the wait ended: the pictures that are textures now, the ones that are not, and whether there was a second round. */
export type StoryArtResult = { came: string[]; missing: string[]; retried: boolean };

/**
 * Reads and loads `keys`, waiting `timeoutMs`, then once more for `retryMs` when some have not come
 * (see the top of this file). Never rejects: a read or a load that throws is a picture that did not
 * come. Once it has answered it loads nothing more, whatever a late read brings.
 * @example
 * const { missing } = await loadStoryArt({
 *   keys, read: storyArt.read, load: (files, ms) => loadArt(this.load, files, ms, console.warn),
 *   has: key => this.textures.exists(key), timeoutMs: 8000, retryMs: 8000, clock: wallClock, warn: console.warn,
 * });
 */
export async function loadStoryArt(o: StoryArtOptions): Promise<StoryArtResult> {
  const { keys, clock } = o, started = clock.now(), retryMs = Math.max(0, o.retryMs);
  const result = (retried: boolean): StoryArtResult => ({ came: keys.filter(k => o.has(k)), missing: keys.filter(k => !o.has(k)), retried });
  if (keys.length === 0) return result(false);

  /** The pictures being read or loaded right now. */
  const flying = new Set<string>();
  /** The reads (each with its load) that have not ended. */
  let running = 0;
  /** When the wait ends for good; a load is given until then. */
  let end = started + o.timeoutMs + retryMs;
  let over = false;
  let wake: (() => void) | null = null;

  const attempt = async (wanted: readonly string[]): Promise<void> => {
    running++;
    for (const k of wanted) flying.add(k);
    let loading: string[] = [];
    try {
      const urls = await o.read(wanted);
      const files: Record<string, string> = {};
      for (const k of wanted) {
        if (typeof urls[k] === 'string' && !o.has(k)) files[k] = urls[k];
        else {
          if (typeof urls[k] === 'string') o.drop?.(urls[k]);
          flying.delete(k);
        }
      }
      if (over) for (const url of Object.values(files)) o.drop?.(url);
      if (over || Object.keys(files).length === 0) return;
      const loaded = await o.load(files, Math.max(0, end - clock.now()));
      // A load that ran out of its wait is still loading: its pictures are not read again.
      if (loaded.timedOut) loading = Object.keys(files);
    } catch {
      // Not read, or not loaded: those pictures have not come, which is all the caller needs to know.
    } finally {
      for (const k of wanted) if (!loading.includes(k)) flying.delete(k);
      running--;
      wake?.();
    }
  };

  /**
   * One round: `settled` is asked now and each time a read ends, until it says the round has nothing
   * left to wait for or `ms` have passed. The round's end is the clock's call alone, so a clock whose
   * time stands still or jumps never makes the wait longer.
   */
  const round = (ms: number, settled: () => boolean): Promise<void> => new Promise(resolve => {
    if (ms <= 0 || settled()) { resolve(); return; }
    let off = (): void => {};
    const done = (): void => { off(); wake = null; resolve(); };
    wake = () => { if (settled()) done(); };
    off = clock.after(ms, done);
  });

  void attempt(keys);
  await round(o.timeoutMs, () => running === 0);

  let retried = false;
  if (retryMs > 0 && keys.some(k => !o.has(k))) {
    retried = true;
    end = Math.min(end, clock.now() + retryMs);
    o.onRetry?.();
    const again = new Set<string>();
    await round(retryMs, () => {
      // What has failed by now and was not read again yet; what is still flying is left alone.
      const failed = keys.filter(k => !o.has(k) && !flying.has(k) && !again.has(k));
      for (const k of failed) again.add(k);
      if (failed.length > 0) void attempt(failed);
      return running === 0;
    });
  }

  over = true;
  const r = result(retried);
  if (r.missing.length > 0) {
    const waited = `${Math.round(clock.now() - started)} ms${retried ? ', the second wait included' : ''}`;
    o.warn(`story: these pictures did not come (${waited}) and show what stands in for them: ${r.missing.join(', ')}`);
  }
  return r;
}
