// Vitest: the battle guides shown on this device (src/platform/guidesSeen.ts), kept apart from the
// save under their own key (spec 2026-12-26-battle-teaching §1).
import { describe, expect, it } from 'vitest';
import { parseSeenGuides } from '../../../src/core/battleGuide';
import type { KeyValueStore } from '../../../src/core/save';
import { GUIDES_SEEN_KEY, loadSeenGuides } from '../../../src/platform/guidesSeen';

/** A Map-backed store that counts its writes; `failing` makes every call reject. */
function memoryStore(initial: Record<string, string> = {}, failing = false): KeyValueStore & { data: Map<string, string>; writes: number } {
  const data = new Map(Object.entries(initial));
  const store = {
    data, writes: 0,
    async get(k: string) { if (failing) throw new Error('read failed'); return data.get(k) ?? null; },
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
});
