// Vitest: 메뉴 › 데이터 초기화 (src/platform/resetData.ts): what a reset takes off the device, what
// it leaves, that it stops the game's saving first (the saver's seal, src/core/save.ts), so no
// write under way, queued or retried puts the old progress back, and that a failed or impossible
// wipe leaves the save where it was and lets the game save again (unseal).
import { describe, expect, it } from 'vitest';
import { loadTestPack } from '../fixtures/pack';
import { newProgress } from '../../../src/core/progress';
import { SAVE_CORRUPT_KEY, SAVE_KEY, createSaver, loadSave, type KeyValueStore } from '../../../src/core/save';
import { SETTINGS_KEY } from '../../../src/core/settings';
import { EVENTS_SEEN_KEY } from '../../../src/platform/eventsSeen';
import { GUIDES_SEEN_KEY } from '../../../src/platform/guidesSeen';
import { LINE_MEMORY_KEY } from '../../../src/platform/lineMemory';
import { BOARD_SEEN } from '../../../src/platform/bulletinFeed';
import { RESET_KEYS, resetDeviceData } from '../../../src/platform/resetData';

const pack = loadTestPack();

/** Keys a reset must leave: settings, the 19+ answer, what is known of the fetched content, the clock, a save's backup. */
const KEEP = [SETTINGS_KEY, 'funch.adult', 'funch.serverScripts', 'funch.clock', 'funch.diag', SAVE_CORRUPT_KEY];

/**
 * A Map-backed store that logs every call in order. `failOn` makes removing that key reject;
 * `setMs` delays each write (a write still under way when the reset starts); `noRemove` leaves
 * remove out (a store that cannot take keys away).
 */
function memoryStore(initial: Record<string, string>, opts: { failOn?: string; setMs?: number; noRemove?: boolean; failSets?: number } = {}): KeyValueStore & { data: Map<string, string>; log: string[] } {
  let failSets = opts.failSets ?? 0;
  const data = new Map(Object.entries(initial));
  const log: string[] = [];
  const store: KeyValueStore & { data: Map<string, string>; log: string[] } = {
    data, log,
    async get(k) { return data.get(k) ?? null; },
    async set(k, v) {
      if (failSets > 0) { failSets--; throw new Error('quota'); }
      if (opts.setMs) await new Promise((r) => setTimeout(r, opts.setMs));
      log.push(`set ${k}`);
      data.set(k, v);
    },
  };
  if (!opts.noRemove) {
    store.remove = async (k) => {
      if (k === opts.failOn) throw new Error('remove failed');
      log.push(`remove ${k}`);
      data.delete(k);
    };
  }
  return store;
}

/** A device that has played: a save, the records kept beside it, and the keys a reset leaves. */
function played(): Record<string, string> {
  const progress = { ...newProgress(pack), playerName: '한결', seenScenes: ['ch1_intro'], currency: 300 };
  return {
    [SAVE_KEY]: JSON.stringify(progress),
    [GUIDES_SEEN_KEY]: '["weak","rally"]',
    [BOARD_SEEN]: '["post-1"]',
    [EVENTS_SEEN_KEY]: '["winter"]',
    [LINE_MEMORY_KEY]: '{"care_talk_taeho":["a"]}',
    ...Object.fromEntries(KEEP.map((k) => [k, `kept ${k}`])),
  };
}

describe('resetDeviceData', () => {
  it('takes away the save and the records kept beside it, and leaves settings, the 19+ answer and the content and clock keys', async () => {
    // Arrange
    const store = memoryStore(played());

    // Act
    const ok = await resetDeviceData(store, async () => {});

    // Assert
    expect(ok).toBe(true);
    for (const k of [SAVE_KEY, GUIDES_SEEN_KEY, EVENTS_SEEN_KEY, BOARD_SEEN, LINE_MEMORY_KEY]) expect(store.data.has(k), k).toBe(false);
    for (const k of KEEP) expect(store.data.get(k), k).toBe(`kept ${k}`);
    expect([...RESET_KEYS].sort()).toEqual([SAVE_KEY, GUIDES_SEEN_KEY, EVENTS_SEEN_KEY, BOARD_SEEN, LINE_MEMORY_KEY].sort());
  });

  it('leaves a device whose next launch starts a new game, not a recovered one', async () => {
    // Arrange
    const store = memoryStore(played());

    // Act
    await resetDeviceData(store, async () => {});
    const next = await loadSave(store, pack);

    // Assert
    expect(next.recovered).toBe(false);
    expect(next.locked).toBe(false);
    expect(next.progress).toEqual(newProgress(pack));
  });

  it('removes the save last', async () => {
    // Arrange
    const store = memoryStore(played());

    // Act
    await resetDeviceData(store, async () => {});

    // Assert
    expect(store.log.at(-1)).toBe(`remove ${SAVE_KEY}`);
    expect(store.log.filter((l) => l.startsWith('remove '))).toHaveLength(RESET_KEYS.length);
  });

  it('waits for a save write under way, so it cannot put the old progress back after the wipe', async () => {
    // Arrange: a slow store and a save still being written when the reset starts.
    const store = memoryStore(played(), { setMs: 20 });
    const save = createSaver(store, () => {});
    void save({ ...newProgress(pack), playerName: '한결', currency: 900 });

    // Act
    const ok = await resetDeviceData(store, () => save.seal());
    await new Promise((r) => setTimeout(r, 40)); // anything still queued has landed by now

    // Assert
    expect(ok).toBe(true);
    expect(store.log.indexOf(`set ${SAVE_KEY}`)).toBeLessThan(store.log.indexOf(`remove ${GUIDES_SEEN_KEY}`));
    expect(store.data.has(SAVE_KEY)).toBe(false);
  });

  it('resolves false and keeps the save when a remove fails part way', async () => {
    // Arrange
    const store = memoryStore(played(), { failOn: LINE_MEMORY_KEY });
    const warnings: unknown[][] = [];

    // Act
    const ok = await resetDeviceData(store, async () => {}, (...a) => warnings.push(a));

    // Assert
    expect(ok).toBe(false);
    expect(store.data.get(SAVE_KEY)).toBe(played()[SAVE_KEY]);
    expect(warnings).toHaveLength(1);
  });

  it('resolves false and changes nothing on a store that cannot take keys away', async () => {
    // Arrange
    const before = played();
    const store = memoryStore(before, { noRemove: true });
    const warnings: unknown[][] = [];

    // Act
    const ok = await resetDeviceData(store, async () => {}, (...a) => warnings.push(a));

    // Assert
    expect(ok).toBe(false);
    expect(Object.fromEntries(store.data)).toEqual(before);
    expect(warnings).toHaveLength(1);
  });
});

describe('the saver\'s seal (what the reset stops saving with)', () => {
  /** A progress the saver writes (it must load back). */
  const later = (currency: number) => ({ ...newProgress(pack), playerName: '한결', currency });

  it('keeps a retry that comes due after the wipe from writing the old progress back', async () => {
    // Arrange: the first write fails (a full store), so a retry is waiting.
    const store = memoryStore(played(), { failSets: 1 });
    const due: (() => void)[] = [];
    const save = createSaver(store, () => {}, { schedule: (fn) => { due.push(fn); } });
    await save(later(900));
    expect(due).toHaveLength(1);

    // Act: the reset, then the retry comes due.
    const ok = await resetDeviceData(store, () => save.seal());
    due.forEach((fn) => fn());
    await save.flush();

    // Assert
    expect(ok).toBe(true);
    expect(store.data.has(SAVE_KEY)).toBe(false);
  });

  it('keeps a save asked for after the seal, or queued behind a write under way, from the store', async () => {
    // Arrange
    const store = memoryStore({}, { setMs: 10 });
    const save = createSaver(store, () => {});
    const first = save(later(1));
    const queued = save(later(2));
    await new Promise((r) => setTimeout(r, 0)); // the first write has started, the second waits behind it

    // Act
    const sealed = save.seal();
    const after = save(later(3));
    await sealed;

    // Assert: the write under way finished before the seal resolved; nothing after it was written.
    expect(await first).toBe(true);
    expect(await queued).toBe(false);
    expect(await after).toBe(false);
    expect(JSON.parse(store.data.get(SAVE_KEY)!).currency).toBe(1);
  });

  it('writes the newest progress again on unseal when a write was kept back', async () => {
    // Arrange
    const store = memoryStore({});
    const save = createSaver(store, () => {});
    await save.seal();
    await save(later(5));
    expect(store.data.has(SAVE_KEY)).toBe(false);

    // Act: the reset failed, so the game saves again.
    save.unseal();
    await save.flush();

    // Assert
    expect(JSON.parse(store.data.get(SAVE_KEY)!).currency).toBe(5);
  });
});
