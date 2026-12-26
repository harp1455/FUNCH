// Vitest: the battle guides shown on this device (src/platform/guidesSeen.ts), kept apart from the
// save under their own key (spec 2026-12-26-battle-teaching §1).
import { describe, expect, it } from 'vitest';
import { parseSeenGuides } from '../../../src/core/battleGuide';
import type { KeyValueStore } from '../../../src/core/save';
import { GUIDES_SEEN_KEY, loadSeenGuides } from '../../../src/platform/guidesSeen';

/**
 * A Map-backed store that counts its writes; `failing` makes every call reject, `failReads` makes
 * the first that many reads reject.
 */
function memoryStore(initial: Record<string, string> = {}, failing = false, failReads = 0): KeyValueStore & { data: Map<string, string>; writes: number } {
  const data = new Map(Object.entries(initial));
  let reads = 0;
  const store = {
    data, writes: 0,
    async get(k: string) { if (failing || reads++ < failReads) throw new Error('read failed'); return data.get(k) ?? null; },
    async set(k: string, v: string) { if (failing) throw new Error('write failed'); store.writes++; data.set(k, v); },
  };
  return store;
}

/** Lets the queued store writes run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('loadSeenGuides', () => {
  it('reads what the store holds and stores added ids under its own key, once each', async () => {
    // Arrange
    const store = memoryStore({ [GUIDES_SEEN_KEY]: '["weak"]' });

    // Act
    const seen = await loadSeenGuides(store);
    seen.add('rally');
    seen.add('rally', 'weak');
    seen.add('ult', 'heat', 'ult');
    await settle();

    // Assert
    expect(seen.ids()).toEqual(['weak', 'rally', 'ult', 'heat']);
    expect(store.writes).toBe(2);
    expect(parseSeenGuides(store.data.get(GUIDES_SEEN_KEY) ?? null)).toEqual(['weak', 'rally', 'ult', 'heat']);
    expect(GUIDES_SEEN_KEY).toBe('funch.guides.seen');
  });

  it('keeps working when the store cannot be read or written, and warns', async () => {
    // Arrange
    const warnings: unknown[][] = [];

    // Act
    const seen = await loadSeenGuides(memoryStore({}, true), (...a) => warnings.push(a));
    seen.add('block');
    await settle();

    // Assert
    expect(seen.ids()).toEqual(['block']);
    expect(warnings).toHaveLength(2);
  });

  it('after a failed read, keeps the ids the store holds when it writes, and writes nothing while the store stays unreadable', async () => {
    // Arrange: an earlier launch stored three battle guides; this launch's first read fails.
    const stored = '["weak","rally","heat"]';
    const warnings: unknown[][] = [];
    const flaky = memoryStore({ [GUIDES_SEEN_KEY]: stored }, false, 1);
    const unreadable = memoryStore({ [GUIDES_SEEN_KEY]: stored }, false, 99);

    // Act
    const seen = await loadSeenGuides(flaky, (...a) => warnings.push(a));
    seen.add('care');
    await settle();
    const blind = await loadSeenGuides(unreadable, () => {});
    blind.add('care');
    await settle();

    // Assert: the stored ids are kept (read again before the write) and the list holds them now.
    expect(parseSeenGuides(flaky.data.get(GUIDES_SEEN_KEY) ?? null)).toEqual(['weak', 'rally', 'heat', 'care']);
    expect(seen.ids()).toEqual(['weak', 'rally', 'heat', 'care']);
    expect(warnings).toHaveLength(1);
    // Still unreadable: nothing is written over the stored list; this launch still counts the guide shown.
    expect(unreadable.writes).toBe(0);
    expect(unreadable.data.get(GUIDES_SEEN_KEY)).toBe(stored);
    expect(blind.ids()).toEqual(['care']);
  });
});
