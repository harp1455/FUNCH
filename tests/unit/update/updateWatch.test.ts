import { describe, expect, it } from 'vitest';
import type { UpdateOffer } from '../../../src/core/appUpdate';
import type { SessionStore } from '../../../src/core/contentApply';
import { OFFERED_KEY, createAppOffers, releaseTries, repeatTask } from '../../../src/core/updateWatch';

/** Lets every pending promise callback run. */
const settle = (): Promise<void> => new Promise(r => { setTimeout(r, 0); });

/** A hand-wound clock and interval: tick(ms) moves time and fires the interval when it is due. */
function clock() {
  let t = 0, fn: (() => void) | null = null, every = 0, next = 0;
  return {
    now: () => t,
    every: (f: () => void, ms: number) => {
      fn = f; every = ms; next = t + ms;
      return () => { fn = null; };
    },
    async tick(ms: number) {
      const end = t + ms;
      while (fn && next <= end) {
        await settle();
        t = next;
        next += every;
        fn();
        await settle();
      }
      t = end;
      await settle();
    },
  };
}

/** A task that counts its runs and finishes only when told to. */
function task() {
  let runs = 0;
  const done: (() => void)[] = [];
  return {
    get runs() { return runs; },
    run: () => { runs++; return new Promise<void>(r => { done.push(r); }); },
    finish: async () => { done.splice(0).forEach(r => r()); await settle(); },
  };
}

const session = (): SessionStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); } };
};
const offer = (build: number): UpdateOffer => ({ latest: { build, version: '0.1.0', commit: 'abc1234', apk: `funch-${build}.apk`, sha256: 'ab'.repeat(32), size: 1 }, installed: 5 });

describe('repeatTask', () => {
  it('runs at once, then again every everyMs', async () => {
    const c = clock(), t = task();
    repeatTask({ task: t.run, everyMs: 1000, gapMs: 300, now: c.now, every: c.every });
    expect(t.runs).toBe(1);
    await t.finish();
    await c.tick(999);
    expect(t.runs).toBe(1);
    await c.tick(1);
    expect(t.runs).toBe(2);
  });

  it('never starts a run while one is still going', async () => {
    const c = clock(), t = task();
    const r = repeatTask({ task: t.run, everyMs: 1000, gapMs: 0, now: c.now, every: c.every });
    await c.tick(3000);
    r.poke();
    expect(t.runs).toBe(1);
    await t.finish();
    r.poke();
    expect(t.runs).toBe(2);
  });

  it('runs on poke only when gapMs has passed since the last start', async () => {
    const c = clock(), t = task();
    const r = repeatTask({ task: t.run, everyMs: 10_000, gapMs: 300, now: c.now, every: c.every });
    await t.finish();
    await c.tick(299);
    r.poke();
    expect(t.runs).toBe(1);
    await c.tick(1);
    r.poke();
    expect(t.runs).toBe(2);
  });

  it('a task that throws does not stop the next runs', async () => {
    const c = clock();
    let runs = 0;
    repeatTask({ task: async () => { runs++; throw new Error('offline'); }, everyMs: 100, gapMs: 0, now: c.now, every: c.every });
    await c.tick(250);
    expect(runs).toBe(3);
  });

  it('stop() ends the repeats and pokes', async () => {
    const c = clock(), t = task();
    const r = repeatTask({ task: t.run, everyMs: 100, gapMs: 0, now: c.now, every: c.every });
    await t.finish();
    r.stop();
    await c.tick(1000);
    r.poke();
    expect(t.runs).toBe(1);
  });
});

describe('releaseTries', () => {
  it('lets a release that failed to download try again up to the limit', () => {
    const tries = releaseTries(3);
    for (let i = 0; i < 3; i++) {
      expect(tries.allowed('1.0.4')).toBe(true);
      tries.failed('1.0.4', 'failed');
    }
    expect(tries.allowed('1.0.4')).toBe(false);
    expect(tries.allowed('1.0.5')).toBe(true);
  });

  it('never tries again a release the game could not boot with', () => {
    const tries = releaseTries(3);
    tries.failed('1.0.4', 'invalid');
    expect(tries.allowed('1.0.4')).toBe(false);
  });
});

describe('createAppOffers', () => {
  it('is unchecked until a check answers, then offers a newer build once', () => {
    const s = session(), offers = createAppOffers(s);
    expect(offers.checked).toBe(false);
    expect(offers.take()).toBeNull();
    offers.set(offer(99));
    expect(offers.checked).toBe(true);
    expect(offers.waiting).toBe(true);
    expect(offers.take()?.latest.build).toBe(99);
    expect(offers.waiting).toBe(false);
    expect(offers.take()).toBeNull();
    expect(s.data.get(OFFERED_KEY)).toBe('99');
  });

  it('a check that finds nothing keeps the last offer; a newer build is offered again', () => {
    const offers = createAppOffers(session());
    offers.set(offer(99));
    offers.take();
    offers.set(null);
    expect(offers.checked).toBe(true);
    expect(offers.take()).toBeNull();
    offers.set(offer(99));
    expect(offers.take()).toBeNull();
    offers.set(offer(100));
    expect(offers.take()?.latest.build).toBe(100);
  });

  it('a build already offered before a reload of the page is not offered again', () => {
    const s = session();
    createAppOffers(s).set(offer(99));
    s.data.set(OFFERED_KEY, '99');
    const after = createAppOffers(s);
    after.set(offer(99));
    expect(after.take()).toBeNull();
  });

  it('tells listeners when a check answers', () => {
    const offers = createAppOffers(null);
    let calls = 0;
    const off = offers.onChange(() => { calls++; });
    offers.set(null);
    offers.set(offer(99));
    off();
    offers.set(offer(100));
    expect(calls).toBe(2);
    expect(offers.take()?.latest.build).toBe(100);
  });
});
