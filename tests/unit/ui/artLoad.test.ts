// Vitest: loading the bundled character art at boot (src/ui/artLoad.ts) — bounded, never fatal.
import { describe, expect, it, vi } from 'vitest';
import { loadArt, type ImageLoader } from '../../../src/ui/artLoad';

/** A loader stand-in: records the queued files; `finish` plays the load with the given files failing. */
function fakeLoader() {
  const queued: [string, string][] = [];
  let onError: ((file: { key: string }) => void) | null = null;
  let onComplete: (() => void) | null = null;
  let started = 0;
  const loader: ImageLoader = {
    image: (key, url) => { queued.push([key, url]); },
    on: (_e, fn) => { onError = fn; },
    off: () => { onError = null; },
    once: (_e, fn) => { onComplete = fn; },
    start: () => { started++; },
  };
  return {
    loader, queued, started: () => started,
    finish(failing: string[] = []) { failing.forEach(key => onError?.({ key })); onComplete?.(); },
  };
}

describe('loadArt', () => {
  it('queues every picture under its key and reports them loaded once the loader completes', async () => {
    const f = fakeLoader(), warn = vi.fn();
    const done = loadArt(f.loader, { taeho_default_neutral: 'u1', cutin_taeho: 'u2' }, 1000, warn);
    expect(f.queued).toEqual([['taeho_default_neutral', 'u1'], ['cutin_taeho', 'u2']]);
    expect(f.started()).toBe(1);
    f.finish();
    expect(await done).toEqual({ loaded: ['taeho_default_neutral', 'cutin_taeho'], failed: [], timedOut: false });
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports a picture that fails and warns, and the rest still load', async () => {
    const f = fakeLoader(), warn = vi.fn();
    const done = loadArt(f.loader, { a_bust_neutral: 'u1', b_bust_neutral: 'u2' }, 1000, warn);
    f.finish(['b_bust_neutral']);
    expect(await done).toEqual({ loaded: ['a_bust_neutral'], failed: ['b_bust_neutral'], timedOut: false });
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0][0])).toContain('b_bust_neutral');
  });

  it('stops waiting after timeoutMs, says so, and never rejects', async () => {
    vi.useFakeTimers();
    try {
      const f = fakeLoader(), warn = vi.fn();
      const done = loadArt(f.loader, { a_bust_neutral: 'u1' }, 500, warn);
      await vi.advanceTimersByTimeAsync(500);
      expect(await done).toEqual({ loaded: [], failed: [], timedOut: true });
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('with no pictures, starts nothing and answers at once', async () => {
    const f = fakeLoader(), warn = vi.fn();
    expect(await loadArt(f.loader, {}, 1000, warn)).toEqual({ loaded: [], failed: [], timedOut: false });
    expect(f.started()).toBe(0);
  });
});
