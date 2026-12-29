// Vitest: a story's wait for its own pictures (src/ui/storyArtLoad.ts, spec 2026-12-26-first-run
// §3.8): a first wait, then one more round in which what is still being read is waited for (never
// read again) and what failed is read once more; after both, the story starts without what did not
// come. Reading, loading, the textures and the clock are stand-ins, so no time really passes.
import { describe, expect, it, vi } from 'vitest';
import type { ArtLoadResult } from '../../../src/ui/artLoad';
import { loadStoryArt, wallClock, type ArtClock, type StoryArtResult } from '../../../src/ui/storyArtLoad';

/** The two waits of these tests (ms). */
const FIRST = 800, AGAIN = 600;

/** The address a read gives for `key`. */
const url = (key: string): string => `blob:${key}`;
/** What a read of `keys` gives when every one of them could be read. */
const urls = (...keys: string[]): Record<string, string> => Object.fromEntries(keys.map(k => [k, url(k)]));
/** Lets everything that has settled run on. */
const flush = (): Promise<void> => new Promise(done => setImmediate(done));

/**
 * A device stand-in: reads and loads are recorded and end when the test says so, a finished load
 * makes its pictures textures (but for `failing`), and the clock moves only with advance(). With
 * `stuck`, the clock still calls back in time but always tells the same time.
 */
function device(stuck = false) {
  const textures = new Set<string>();
  const reads: { keys: string[]; give(files: Record<string, string>): void; fail(e: unknown): void }[] = [];
  const loads: { files: Record<string, string>; waitMs: number; finish(failing?: string[], timedOut?: boolean): void }[] = [];
  const timers: { at: number; fn: () => void }[] = [];
  let now = 0;
  const clock: ArtClock = {
    now: () => (stuck ? 0 : now),
    after: (ms, fn) => {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => { const i = timers.indexOf(timer); if (i >= 0) timers.splice(i, 1); };
    },
  };
  const warn = vi.fn(), onRetry = vi.fn();
  /** The addresses the wait let go without loading them. */
  const dropped: string[] = [];
  return {
    textures, reads, loads, clock, warn, onRetry, dropped,
    /** The calls still waiting on the clock. */
    timers: () => timers.length,
    /** Starts the wait for `keys`. */
    run: (keys: string[], timeoutMs = FIRST, retryMs = AGAIN): Promise<StoryArtResult> => loadStoryArt({
      keys, timeoutMs, retryMs, clock, warn, onRetry,
      drop: u => { dropped.push(u); },
      has: key => textures.has(key),
      read: wanted => new Promise((give, fail) => { reads.push({ keys: [...wanted], give, fail }); }),
      load: (files, waitMs) => new Promise<ArtLoadResult>(done => {
        loads.push({
          files, waitMs,
          finish: (failing = [], timedOut = false) => {
            const loaded = timedOut ? [] : Object.keys(files).filter(k => !failing.includes(k));
            for (const k of loaded) textures.add(k);
            done({ loaded, failed: [], timedOut });
          },
        });
      }),
    }),
    /** Moves the clock on by `ms`, running what falls due in order. */
    async advance(ms: number): Promise<void> {
      const end = now + ms;
      await flush();
      for (;;) {
        const due = timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1);
        now = due.at;
        due.fn();
        await flush();
      }
      now = end;
    },
  };
}

describe('loadStoryArt', () => {
  it('reads and loads every picture once when all come in time, and does not retry', async () => {
    const d = device();
    const done = d.run(['bg_office_day', 'cg_test_01']);
    await flush();
    expect(d.reads.map(r => r.keys)).toEqual([['bg_office_day', 'cg_test_01']]);

    d.reads[0].give(urls('bg_office_day', 'cg_test_01'));
    await flush();
    expect(d.loads.map(l => l.files)).toEqual([urls('bg_office_day', 'cg_test_01')]);
    expect(d.loads[0].waitMs).toBe(FIRST + AGAIN); // a slow load may run on into the second round
    d.loads[0].finish();

    expect(await done).toEqual({ came: ['bg_office_day', 'cg_test_01'], missing: [], retried: false });
    expect(d.reads).toHaveLength(1);
    expect(d.onRetry).not.toHaveBeenCalled();
    expect(d.warn).not.toHaveBeenCalled();
    expect(d.timers()).toBe(0); // nothing is left waiting on the clock
  });

  it('keeps waiting for a slow read in the second round and loads it when it comes', async () => {
    const d = device();
    const done = d.run(['cg_test_01']);
    await d.advance(FIRST);
    expect(d.onRetry).toHaveBeenCalledOnce();
    expect(d.reads).toHaveLength(1); // the read still running is not started again

    await d.advance(AGAIN - 100);
    d.reads[0].give(urls('cg_test_01'));
    await flush();
    expect(d.loads[0].waitMs).toBe(100); // what is left of the second round
    d.loads[0].finish();

    expect(await done).toEqual({ came: ['cg_test_01'], missing: [], retried: true });
    expect(d.reads).toHaveLength(1);
    expect(d.warn).not.toHaveBeenCalled();
  });

  it('reads a picture that could not be read once more, at once, and it comes on the retry', async () => {
    const d = device();
    const done = d.run(['bg_office_day', 'cg_test_01']);
    await flush();
    d.reads[0].give(urls('bg_office_day')); // cg_test_01 could not be read
    await flush();
    d.loads[0].finish();
    await flush();

    expect(d.clock.now()).toBe(0); // the first round had nothing left to wait for
    expect(d.onRetry).toHaveBeenCalledOnce();
    expect(d.reads.map(r => r.keys)).toEqual([['bg_office_day', 'cg_test_01'], ['cg_test_01']]);
    d.reads[1].give(urls('cg_test_01'));
    await flush();
    expect(d.loads[1].files).toEqual(urls('cg_test_01'));
    expect(d.loads[1].waitMs).toBe(AGAIN);
    d.loads[1].finish();

    expect(await done).toEqual({ came: ['bg_office_day', 'cg_test_01'], missing: [], retried: true });
    expect(d.warn).not.toHaveBeenCalled();
  });

  it('reads a picture that was read but did not become a texture once more', async () => {
    const d = device();
    const done = d.run(['bg_office_day', 'cg_test_01']);
    await flush();
    d.reads[0].give(urls('bg_office_day', 'cg_test_01'));
    await flush();
    d.loads[0].finish(['cg_test_01']); // its bytes could not be made a picture
    await flush();

    expect(d.reads.map(r => r.keys)).toEqual([['bg_office_day', 'cg_test_01'], ['cg_test_01']]);
    d.reads[1].give(urls('cg_test_01'));
    await flush();
    d.loads[1].finish();

    expect(await done).toEqual({ came: ['bg_office_day', 'cg_test_01'], missing: [], retried: true });
  });

  it('gives up on a picture that fails twice: it is missing and named in the warning', async () => {
    const d = device();
    const done = d.run(['bg_office_day', 'cg_test_bad']);
    await flush();
    d.reads[0].give(urls('bg_office_day'));
    await flush();
    d.loads[0].finish();
    await flush();
    d.reads[1].give({});

    expect(await done).toEqual({ came: ['bg_office_day'], missing: ['cg_test_bad'], retried: true });
    expect(d.reads).toHaveLength(2); // once more, never a third time
    expect(d.warn).toHaveBeenCalledOnce();
    expect(String(d.warn.mock.calls[0][0])).toContain('cg_test_bad');
    expect(String(d.warn.mock.calls[0][0])).not.toContain('bg_office_day');
    expect(d.timers()).toBe(0);
  });

  it('stops after both waits when a read never comes, and loads nothing that comes later', async () => {
    const d = device();
    const done = d.run(['bg_office_day', 'cg_test_01']);
    await d.advance(FIRST);
    await d.advance(AGAIN);

    expect(await done).toEqual({ came: [], missing: ['bg_office_day', 'cg_test_01'], retried: true });
    expect(d.warn).toHaveBeenCalledOnce();
    expect(String(d.warn.mock.calls[0][0])).toContain('bg_office_day, cg_test_01');
    expect(String(d.warn.mock.calls[0][0])).toContain(String(FIRST + AGAIN));

    d.reads[0].give(urls('bg_office_day', 'cg_test_01')); // the story has started without them
    await flush();
    expect(d.loads).toHaveLength(0);
  });

  it('lets go the addresses of a read that comes back once both waits are over', async () => {
    // Arrange
    const d = device();
    const done = d.run(['bg_office_day', 'cg_test_01']);
    await d.advance(FIRST);
    await d.advance(AGAIN);
    await done;

    // Act: the read comes back late.
    d.reads[0].give(urls('bg_office_day', 'cg_test_01'));
    await flush();

    // Assert
    expect(d.loads).toHaveLength(0);
    expect(d.dropped).toEqual([url('bg_office_day'), url('cg_test_01')]);
  });

  it('lets go the address of a picture that became a texture while it was being read, and loads the rest', async () => {
    // Arrange
    const d = device();
    const done = d.run(['bg_office_day', 'cg_test_01']);
    await flush();

    // Act: another screen made the CG a texture meanwhile.
    d.textures.add('cg_test_01');
    d.reads[0].give(urls('bg_office_day', 'cg_test_01'));
    await flush();
    d.loads[0].finish();

    // Assert
    expect(d.loads[0].files).toEqual(urls('bg_office_day'));
    expect(d.dropped).toEqual([url('cg_test_01')]);
    expect(await done).toEqual({ came: ['bg_office_day', 'cg_test_01'], missing: [], retried: false });
  });

  it('never reads a picture again while its first read is still running', async () => {
    const d = device();
    const done = d.run(['bg_office_day', 'cg_test_01']);
    await d.advance(FIRST);
    await d.advance(AGAIN - 1);
    expect(d.reads.map(r => r.keys)).toEqual([['bg_office_day', 'cg_test_01']]);

    await d.advance(1);
    await done;
    expect(d.reads).toHaveLength(1);
  });

  it('waits on for a load still running at the first limit and reads again only what the read left out', async () => {
    const d = device();
    const done = d.run(['bg_office_day', 'cg_test_01']);
    await flush();
    d.reads[0].give(urls('bg_office_day')); // cg_test_01 could not be read; bg_office_day loads slowly
    await d.advance(FIRST);

    expect(d.reads.map(r => r.keys)).toEqual([['bg_office_day', 'cg_test_01'], ['cg_test_01']]);
    expect(d.loads).toHaveLength(1); // the load in flight is not started again
    d.reads[1].give(urls('cg_test_01'));
    await flush();
    expect(d.loads[1].files).toEqual(urls('cg_test_01'));
    d.loads[0].finish();
    d.loads[1].finish();

    expect(await done).toEqual({ came: ['bg_office_day', 'cg_test_01'], missing: [], retried: true });
    expect(d.reads).toHaveLength(2);
  });

  it('does not read again a picture whose load ran out of its own wait: it is still loading', async () => {
    const d = device();
    const done = d.run(['cg_test_01']);
    await flush();
    d.reads[0].give(urls('cg_test_01'));
    await d.advance(FIRST);
    await d.advance(AGAIN - 1);
    d.loads[0].finish([], true); // the loader's own timer, a moment before the round's

    expect(await done).toEqual({ came: [], missing: ['cg_test_01'], retried: true });
    expect(d.reads).toHaveLength(1);
  });

  it('ends both waits on the clock\'s call, even when the clock\'s time stands still', async () => {
    const d = device(true);
    const done = d.run(['cg_test_01']);
    await d.advance(FIRST - 1);
    expect(d.onRetry).not.toHaveBeenCalled();
    await d.advance(1);
    expect(d.onRetry).toHaveBeenCalledOnce();
    await d.advance(AGAIN);

    expect(await done).toEqual({ came: [], missing: ['cg_test_01'], retried: true });
    expect(d.reads).toHaveLength(1);
    expect(d.timers()).toBe(0);
  });

  it('never rejects: a read that throws is a picture that did not come, read once more', async () => {
    const d = device();
    const done = d.run(['cg_test_01']);
    await flush();
    d.reads[0].fail(new Error('no file store'));
    await flush();
    d.reads[1].fail(new Error('no file store'));

    expect(await done).toEqual({ came: [], missing: ['cg_test_01'], retried: true });
    expect(d.reads).toHaveLength(2);
  });

  it('with no second wait (retryMs 0), starts without what the first wait did not bring', async () => {
    const d = device();
    const done = d.run(['cg_test_01'], FIRST, 0);
    await d.advance(FIRST);

    expect(await done).toEqual({ came: [], missing: ['cg_test_01'], retried: false });
    expect(d.onRetry).not.toHaveBeenCalled();
    expect(d.reads).toHaveLength(1);
  });

  it('with no pictures, reads nothing and answers at once', async () => {
    const d = device();
    expect(await d.run([])).toEqual({ came: [], missing: [], retried: false });
    expect(d.reads).toHaveLength(0);
    expect(d.timers()).toBe(0);
  });
});

describe('wallClock', () => {
  it('calls back once the time has passed, tells that time, and stays quiet when called off', () => {
    vi.useFakeTimers();
    try {
      const due = vi.fn(), calledOff = vi.fn(), from = wallClock.now();
      wallClock.after(300, due);
      wallClock.after(300, calledOff)();

      vi.advanceTimersByTime(299);
      expect(due).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(due).toHaveBeenCalledOnce();
      expect(calledOff).not.toHaveBeenCalled();
      expect(wallClock.now() - from).toBe(300);
    } finally {
      vi.useRealTimers();
    }
  });
});
