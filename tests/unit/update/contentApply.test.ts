// Vitest: what the game does about a content release found while it runs (src/core/contentApply.ts):
// a small one is fetched quietly and then asked about, a large one is asked about first; the page
// reloads only when the player says so, after saving; a release the player put off is left alone
// for the session; one that keeps failing is given up for the launch.
import { describe, expect, it, vi } from 'vitest';
import {
  ASKED_KEY, NOTE_KEY, RESUME_KEY, createContentApply,
  type ContentOffer, type SessionStore, type StageResult, type StageRun,
} from '../../../src/core/contentApply';

/** The size from which a release is asked about before it is fetched, in these tests. */
const ASK = 1000;
/** A release under the asking size, and one over it. */
const SMALL: ContentOffer = { version: '1.0.2', bytes: ASK - 1, count: 1 };
const LARGE: ContentOffer = { version: '1.0.2', bytes: ASK, count: 3 };

function memSession(init: Record<string, string> = {}): SessionStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return {
    data,
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: k => { data.delete(k); },
  };
}

function setup(opts: { session?: SessionStore | null; canReload?: () => boolean; maxTries?: number } = {}) {
  const session = opts.session === undefined ? memSession() : opts.session;
  const reload = vi.fn();
  const order: string[] = [];
  const flush = vi.fn(async () => { order.push('flush'); });
  reload.mockImplementation(() => { order.push('reload'); });
  const apply = createContentApply({
    session, reload, flush, canReload: opts.canReload ?? (() => true), askBytes: ASK, maxTries: opts.maxTries ?? 3,
  });
  return { apply, session, reload, flush, order };
}

/** A staging run that ends with `result` at once. */
const ends = (result: StageResult): StageRun => vi.fn(async () => result);

/** A staging run the test finishes by hand. */
function held(): { run: StageRun; finish: (r: StageResult) => void; calls: number; cancelled: () => boolean } {
  let done: (r: StageResult) => void = () => undefined;
  let asked: () => boolean = () => false;
  const out = {
    calls: 0,
    finish: (r: StageResult) => done(r),
    cancelled: () => asked(),
    run: (o => {
      out.calls += 1;
      asked = o.cancelled;
      return new Promise<StageResult>((resolve) => { done = resolve; });
    }) as StageRun,
  };
  return out;
}

describe('createContentApply: what is due', () => {
  it('has nothing to do before a check finds anything', () => {
    const { apply } = setup();
    expect(apply.available).toBeNull();
    expect(apply.pending).toBeNull();
    expect(apply.downloading).toBe(false);
    expect(apply.due).toBeNull();
  });

  it('fetches a release under the asking size without asking', () => {
    const { apply } = setup();
    apply.found(SMALL, ends('staged'));
    expect(apply.available).toEqual(SMALL);
    expect(apply.due).toBe('fetch');
  });

  it('asks first for a release of the asking size or more', () => {
    const { apply } = setup();
    apply.found(LARGE, ends('staged'));
    expect(apply.due).toBe('offer');
  });

  it('has nothing due while a download runs, then asks to apply what was staged', async () => {
    const { apply } = setup();
    const h = held();
    apply.found(SMALL, h.run);
    const done = apply.download();
    expect(apply.downloading).toBe(true);
    expect(apply.due).toBeNull();
    h.finish('staged');
    expect(await done).toBe('staged');
    expect(apply.downloading).toBe(false);
    expect(apply.available).toBeNull();
    expect(apply.pending).toBe('1.0.2');
    expect(apply.due).toBe('ready');
  });

  it('asks to apply a release a check found already staged', () => {
    const { apply } = setup();
    apply.staged('1.0.2');
    expect(apply.pending).toBe('1.0.2');
    expect(apply.due).toBe('ready');
  });

  it('fetches a newer release before asking about the one already staged, so the player is asked once', async () => {
    const { apply } = setup();
    apply.staged('1.0.2');
    apply.found({ version: '1.0.3', bytes: 10, count: 1 }, ends('staged'));
    expect(apply.due).toBe('fetch');
    await apply.download();
    expect(apply.pending).toBe('1.0.3');
    expect(apply.due).toBe('ready');
  });

  it('ignores a check that finds the release already staged', () => {
    const { apply } = setup();
    apply.staged('1.0.2');
    apply.found(SMALL, ends('staged'));
    expect(apply.available).toBeNull();
    expect(apply.due).toBe('ready');
  });

  it('tells a screen that is waiting whenever something changes', async () => {
    const { apply } = setup();
    const seen: (string | null)[] = [];
    const off = apply.onChange(() => seen.push(apply.due));
    apply.found(SMALL, ends('staged'));
    await apply.download();
    off();
    apply.later();
    expect(seen).toEqual(['fetch', null, 'ready']);
  });
});

describe('createContentApply: putting a release off', () => {
  it('does not ask again in this session for a release the player put off', () => {
    const { apply, session } = setup();
    apply.found(LARGE, ends('staged'));
    apply.later();
    expect(apply.due).toBeNull();
    apply.found(LARGE, ends('staged'));
    expect(apply.due).toBeNull();
    expect(session!.getItem(ASKED_KEY)).toBe('1.0.2');
  });

  it('does not ask again after a reload of the page in the same session', () => {
    const session = memSession({ [ASKED_KEY]: '1.0.2' });
    const { apply } = setup({ session });
    apply.found(LARGE, ends('staged'));
    expect(apply.due).toBeNull();
    apply.staged('1.0.2');
    expect(apply.due).toBeNull();
  });

  it('asks again at the next launch (a new session)', () => {
    const first = setup();
    first.apply.found(LARGE, ends('staged'));
    first.apply.later();
    const next = setup();
    next.apply.found(LARGE, ends('staged'));
    expect(next.apply.due).toBe('offer');
  });

  it('asks about a newer release than the one put off', () => {
    const { apply } = setup({ session: memSession({ [ASKED_KEY]: '1.0.2' }) });
    apply.found({ ...LARGE, version: '1.0.3' }, ends('staged'));
    expect(apply.due).toBe('offer');
  });

  it('puts off the staged release as well: it is applied at the next launch without another question', () => {
    const { apply } = setup();
    apply.staged('1.0.2');
    apply.later();
    expect(apply.pending).toBe('1.0.2');
    expect(apply.due).toBeNull();
  });

  it('puts off a named release before any check found it (the first-run screen said later)', () => {
    const { apply } = setup();
    expect(apply.putOff('1.0.2')).toBe(false);
    apply.later('1.0.2');
    expect(apply.putOff('1.0.2')).toBe(true);
    expect(apply.putOff('1.0.3')).toBe(false);
    apply.found(LARGE, ends('staged'));
    expect(apply.due).toBeNull();
  });
});

describe('createContentApply: downloading', () => {
  it('passes the progress on and hands the run a way to see a cancel', async () => {
    const { apply } = setup();
    const seen: [number, number][] = [];
    apply.found(SMALL, async (o) => {
      o.onProgress(40, 100);
      o.onProgress(100, 100);
      return 'staged';
    });
    await apply.download((done, total) => seen.push([done, total]));
    expect(seen).toEqual([[40, 100], [100, 100]]);
  });

  it('runs one download at a time: a second call joins the first', async () => {
    const { apply } = setup();
    const h = held();
    apply.found(SMALL, h.run);
    const a = apply.download(), b = apply.download();
    h.finish('staged');
    expect(await a).toBe('staged');
    expect(await b).toBe('staged');
    expect(h.calls).toBe(1);
  });

  it('does nothing when there is nothing to download', async () => {
    const { apply } = setup();
    expect(await apply.download()).toBe('cancelled');
    expect(apply.downloading).toBe(false);
  });

  it('keeps a failed release for another try, but not at once: the next check brings it back', async () => {
    const { apply } = setup();
    apply.found(SMALL, ends('failed'));
    expect(await apply.download()).toBe('failed');
    expect(apply.available).toEqual(SMALL);
    expect(apply.due).toBeNull();
    apply.found(SMALL, ends('staged'));
    expect(apply.due).toBe('fetch');
  });

  it('lets the player try a failed download again at once', async () => {
    const { apply } = setup();
    const run = vi.fn<StageRun>().mockResolvedValueOnce('failed').mockResolvedValueOnce('staged');
    apply.found(LARGE, run);
    expect(await apply.download()).toBe('failed');
    expect(await apply.download()).toBe('staged');
    expect(apply.pending).toBe('1.0.2');
  });

  it('gives a release up for the launch after three failed downloads', async () => {
    const { apply } = setup();
    for (let i = 0; i < 3; i++) {
      apply.found(SMALL, ends('failed'));
      expect(apply.due).toBe('fetch');
      await apply.download();
    }
    expect(apply.available).toBeNull();
    apply.found(SMALL, ends('staged'));
    expect(apply.available).toBeNull();
    expect(apply.due).toBeNull();
  });

  it('gives a release up at once when the game could not boot with its pack', async () => {
    const { apply } = setup();
    apply.found(SMALL, ends('invalid'));
    expect(await apply.download()).toBe('invalid');
    expect(apply.available).toBeNull();
    apply.found(SMALL, ends('staged'));
    expect(apply.due).toBeNull();
  });

  it('still tries a newer release after giving one up', async () => {
    const { apply } = setup();
    apply.found(SMALL, ends('invalid'));
    await apply.download();
    apply.found({ ...SMALL, version: '1.0.3' }, ends('staged'));
    expect(apply.due).toBe('fetch');
  });

  it('counts a run that throws as a failed download', async () => {
    const { apply } = setup();
    apply.found(SMALL, async () => { throw new Error('disk full'); });
    expect(await apply.download()).toBe('failed');
    expect(apply.downloading).toBe(false);
  });

  it('stops a download the player cancels, counts no failure and does not ask again this session', async () => {
    const { apply } = setup();
    const h = held();
    apply.found(LARGE, h.run);
    const done = apply.download();
    expect(h.cancelled()).toBe(false);
    apply.cancel();
    expect(h.cancelled()).toBe(true);
    h.finish('cancelled');
    expect(await done).toBe('cancelled');
    expect(apply.available).toEqual(LARGE);
    expect(apply.due).toBeNull();
  });

  it('ignores a newer release found while one is downloading; the next check finds it again', async () => {
    const { apply } = setup();
    const h = held();
    apply.found(SMALL, h.run);
    const done = apply.download();
    apply.found({ ...SMALL, version: '1.0.3' }, ends('staged'));
    expect(apply.available).toEqual(SMALL);
    h.finish('staged');
    await done;
    expect(apply.pending).toBe('1.0.2');
  });
});

describe('createContentApply: applying', () => {
  it('does not reload before a release is staged', async () => {
    const { apply, reload } = setup();
    expect(await apply.apply('Title')).toBe(false);
    apply.found(SMALL, ends('staged'));
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('holds a staged release until asked, then saves first and reloads once', async () => {
    const { apply, reload, order } = setup();
    apply.staged('1.0.2');
    expect(reload).not.toHaveBeenCalled();
    expect(await apply.apply('Title')).toBe(true);
    expect(order).toEqual(['flush', 'reload']);
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload while saving is not working (progress would be lost); the release is applied at the next launch', async () => {
    let ok = false;
    const { apply, reload } = setup({ canReload: () => ok });
    apply.staged('1.0.2');
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    ok = true;
    expect(await apply.apply('Title')).toBe(true);
  });

  it('stays when a save write fails while saving first, and leaves no note', async () => {
    let ok = true;
    const session = memSession();
    const reload = vi.fn();
    const apply = createContentApply({
      session, reload, flush: async () => { ok = false; }, canReload: () => ok, askBytes: ASK, maxTries: 3,
    });
    apply.staged('1.0.2');
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(session.getItem(NOTE_KEY)).toBeNull();
    expect(apply.pending).toBe('1.0.2');
  });

  it('reloads without a session store too (the reload is the player\'s own tap); no note is left', async () => {
    const { apply, reload } = setup({ session: null });
    apply.staged('1.0.2');
    expect(await apply.apply('Title')).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(apply.takeNote()).toBeNull();
  });

  it('leaves a note for the next load with the screen to come back to, read once', async () => {
    const { apply, session } = setup();
    apply.staged('1.0.2');
    await apply.apply('Lobby');
    expect(session!.getItem(NOTE_KEY)).toBe('1.0.2');
    const after = setup({ session }).apply;
    expect(after.takeNote()).toEqual({ version: '1.0.2', resume: 'Lobby' });
    expect(after.takeNote()).toBeNull();
    expect(session!.getItem(RESUME_KEY)).toBeNull();
  });
});
