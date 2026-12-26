// Vitest: the save's optional hunt records (progress.ts `hunts`, spec 2026-12-26-battle-teaching
// §5): they load back as they were, a save without them loads unchanged (no version change, so
// older builds keep reading it), keys this build does not know are kept, and a wrong type in a key
// it knows is unreadable like elsewhere.
import { describe, expect, it } from 'vitest';
import { lostInRow, newProgress, PROGRESS_VERSION } from '../../../src/core/progress';
import { SAVE_CORRUPT_KEY, SAVE_KEY, createSaver, loadSave, serialize, writeSave, type KeyValueStore } from '../../../src/core/save';
import { loadTestPack } from '../fixtures/pack';

const pack = loadTestPack();

/** Map-backed in-memory store. */
function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    async get(k) { return data.get(k) ?? null; },
    async set(k, v) { data.set(k, v); },
  };
}

describe('save: hunts', () => {
  it('keeps the save version, and a new game has no hunt records', () => {
    // Arrange
    const p = newProgress(pack);

    // Act
    const lost = lostInRow(p, 'ch1_hunt1');

    // Assert
    expect(PROGRESS_VERSION).toBe(4);
    expect('hunts' in p).toBe(false);
    expect(lost).toBe(0);
  });

  it('round-trips hunt records, and lostInRow reads them', async () => {
    // Arrange
    const store = memoryStore();
    const p = { ...newProgress(pack), hunts: { ch1_hunt1: { lost: 2 }, ch1_mujin: { lost: 0 } } };

    // Act
    await writeSave(store, p);
    const r = await loadSave(store, pack);

    // Assert
    expect(r).toEqual({ progress: p, recovered: false, locked: false });
    expect(lostInRow(r.progress, 'ch1_hunt1')).toBe(2);
    expect(lostInRow(r.progress, 'ch1_mujin')).toBe(0);
    expect(lostInRow(r.progress, 'nowhere')).toBe(0);
  });

  it('keeps keys a later build may add, inside a record and in a record without lost', async () => {
    // Arrange: 통합 15 is to add clears and best rounds to the same records.
    const p = { ...newProgress(pack), hunts: { ch1_hunt1: { lost: 1, clears: 3, best: 7 }, ch1_mujin: { clears: 1 } } };

    // Act
    const r = await loadSave(memoryStore({ [SAVE_KEY]: serialize(p) }), pack);

    // Assert
    expect(r.recovered).toBe(false);
    expect(r.progress).toStrictEqual(p);
    expect(lostInRow(r.progress, 'ch1_mujin')).toBe(0);
  });

  it.each([
    ['records that are a list', { hunts: [] }],
    ['records that are null', { hunts: null }],
    ['a record that is a number', { hunts: { ch1_hunt1: 2 } }],
    ['a lost that is text', { hunts: { ch1_hunt1: { lost: '2' } } }],
    ['a lost below 0', { hunts: { ch1_hunt1: { lost: -1 } } }],
    ['a lost that is not whole', { hunts: { ch1_hunt1: { lost: 1.5 } } }],
  ])('treats %s as unreadable: backed up, and a new game', async (_, change) => {
    // Arrange
    const raw = JSON.stringify({ ...newProgress(pack), currency: 9, ...change });
    const store = memoryStore({ [SAVE_KEY]: raw });

    // Act
    const r = await loadSave(store, pack);

    // Assert
    expect(r).toEqual({ progress: newProgress(pack), recovered: true, locked: false });
    expect(store.data.get(SAVE_CORRUPT_KEY)).toBe(raw);
  });

  it('never writes a record it could not read back; the last good save stays', async () => {
    // Arrange
    const good = { ...newProgress(pack), hunts: { ch1_hunt1: { lost: 1 } } };
    const store = memoryStore({ [SAVE_KEY]: serialize(good) });
    const save = createSaver(store, () => {}, { schedule: () => {} });

    // Act
    const ok = await save({ ...good, hunts: { ch1_hunt1: { lost: 'x' as unknown as number } } });

    // Assert
    expect(ok).toBe(false);
    expect(store.data.get(SAVE_KEY)).toBe(serialize(good));
  });
});
