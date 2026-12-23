// Vitest: the save's optional season fields (spec 2026-12-23-seasons-ranking-board §2.3): claimed
// rewards, titles and the shown title load back as they were, a save without them loads unchanged (no version
// change, so older builds keep reading it), and a wrong type there is unreadable like elsewhere.
import { describe, expect, it } from 'vitest';
import { newProgress, PROGRESS_VERSION } from '../../../src/core/progress';
import { SAVE_CORRUPT_KEY, SAVE_KEY, createSaver, loadSave, serialize, writeSave, type KeyValueStore } from '../../../src/core/save';
import { shownTitle } from '../../../src/core/titles';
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

describe('save: eventClaims, titles and title', () => {
  it('keeps the save version, and a new game has none of the fields', () => {
    expect(PROGRESS_VERSION).toBe(4);
    const p = newProgress(pack);
    expect('eventClaims' in p).toBe(false);
    expect('titles' in p).toBe(false);
    expect('title' in p).toBe(false);
  });

  it('round-trips claimed rewards, titles and the shown title', async () => {
    // Arrange
    const store = memoryStore();
    const p = { ...newProgress(pack), eventClaims: ['winter:r1', 'winter:r2'], titles: ['눈길 개척자'], title: '눈길 개척자' };

    // Act
    await writeSave(store, p);
    const r = await loadSave(store, pack);

    // Assert
    expect(r).toEqual({ progress: p, recovered: false, locked: false });
  });

  it('loads a save without them unchanged, adding neither', async () => {
    // Arrange
    const old = { ...newProgress(pack), currency: 42 };

    // Act
    const r = await loadSave(memoryStore({ [SAVE_KEY]: serialize(old) }), pack);

    // Assert
    expect(r.recovered).toBe(false);
    expect(r.progress).toStrictEqual(old);
  });

  it.each([
    ['claims that are not a list', { eventClaims: 'winter:r1' }],
    ['a claim that is not text', { eventClaims: [1] }],
    ['titles that are null', { titles: null }],
    ['a title that is not text', { titles: [{ name: 'x' }] }],
    ['a shown title that is not text', { title: 3 }],
    ['a shown title that is null', { title: null }],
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

  it('never writes titles that are not text; the last good save stays', async () => {
    // Arrange
    const good = { ...newProgress(pack), titles: ['송년회 손님'] };
    const store = memoryStore({ [SAVE_KEY]: serialize(good) });
    const save = createSaver(store, () => {}, { schedule: () => {} });

    // Act
    const ok = await save({ ...good, titles: [3 as unknown as string] });

    // Assert
    expect(ok).toBe(false);
    expect(store.data.get(SAVE_KEY)).toBe(serialize(good));
  });

  it('reads a shown title that is no longer earned, and shows none for it', async () => {
    // Arrange
    const p = { ...newProgress(pack), titles: ['송년회 손님'], title: '눈길 개척자' };

    // Act
    const r = await loadSave(memoryStore({ [SAVE_KEY]: serialize(p) }), pack);

    // Assert
    expect(r.recovered).toBe(false);
    expect(r.progress.title).toBe('눈길 개척자');
    expect(shownTitle(r.progress)).toBeNull();
  });
});
