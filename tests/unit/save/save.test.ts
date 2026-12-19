import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { newProgress, PROGRESS_VERSION } from '../../../src/core/progress';
import {
  SAVE_CORRUPT_KEY,
  SAVE_KEY,
  SAVE_VERSION,
  loadSave,
  serialize,
  writeSave,
  type KeyValueStore,
} from '../../../src/core/save';

const pack = loadBasePack();

/** Map-backed in-memory store. */
function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    async get(k) {
      return data.get(k) ?? null;
    },
    async set(k, v) {
      data.set(k, v);
    },
  };
}

describe('save', () => {
  it('SAVE_VERSION is the progress version', () => {
    expect(SAVE_VERSION).toBe(PROGRESS_VERSION);
  });

  it('starts fresh when there is no save', async () => {
    const r = await loadSave(memoryStore(), pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: false });
  });

  it('round-trips progress', async () => {
    const store = memoryStore();
    const p = { ...newProgress(pack), currency: 42, flags: ['a'] };
    await writeSave(store, p);
    expect(store.data.get(SAVE_KEY)).toBe(serialize(p));
    expect(await loadSave(store, pack)).toEqual({ progress: p, recovered: false });
  });

  it('backs up corrupt JSON, starts fresh and leaves the main key alone', async () => {
    const store = memoryStore({ [SAVE_KEY]: '{not json' });
    const r = await loadSave(store, pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: true });
    expect(store.data.get(SAVE_CORRUPT_KEY)).toBe('{not json');
    expect(store.data.get(SAVE_KEY)).toBe('{not json');
  });

  it('recovers from non-object JSON and wrongly typed fields', async () => {
    for (const raw of ['42', 'null', '[]', JSON.stringify({ ...newProgress(pack), currency: 'x' })]) {
      const store = memoryStore({ [SAVE_KEY]: raw });
      const r = await loadSave(store, pack);
      expect(r.recovered).toBe(true);
      expect(r.progress).toEqual(newProgress(pack));
      expect(store.data.get(SAVE_CORRUPT_KEY)).toBe(raw);
    }
  });

  it('migrates version 0 to current, keeping existing values', async () => {
    const { version: _v, ...rest } = { ...newProgress(pack), currency: 7, flags: ['x'] };
    for (const raw of [{ ...rest, version: 0 }, { currency: 7, flags: ['x'] }]) {
      const store = memoryStore({ [SAVE_KEY]: JSON.stringify(raw) });
      const r = await loadSave(store, pack);
      expect(r.recovered).toBe(false);
      expect(r.progress.version).toBe(SAVE_VERSION);
      expect(r.progress.currency).toBe(7);
      expect(r.progress.flags).toEqual(['x']);
      expect(r.progress.roster).toEqual(newProgress(pack).roster);
      expect(store.data.has(SAVE_CORRUPT_KEY)).toBe(false);
    }
  });

  it('removes character ids that are not in the pack', async () => {
    const base = newProgress(pack);
    const p = { ...base, party: [...base.party, 'ghost'], roster: [...base.roster, 'ghost'] };
    const r = await loadSave(memoryStore({ [SAVE_KEY]: serialize(p) }), pack);
    expect(r.recovered).toBe(false);
    expect(r.progress.party).toEqual(base.party);
    expect(r.progress.roster).toEqual(base.roster);
  });

  it('falls back to the first roster member when the party empties', async () => {
    const base = newProgress(pack);
    const p = { ...base, party: ['ghost'] };
    const r = await loadSave(memoryStore({ [SAVE_KEY]: serialize(p) }), pack);
    expect(r.progress.party).toEqual([base.roster[0]]);
  });

  it('treats a future version as unreadable', async () => {
    const raw = JSON.stringify({ ...newProgress(pack), version: SAVE_VERSION + 1 });
    const store = memoryStore({ [SAVE_KEY]: raw });
    const r = await loadSave(store, pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: true });
    expect(store.data.get(SAVE_CORRUPT_KEY)).toBe(raw);
  });

  it('starts fresh without backup when get() throws', async () => {
    const store = memoryStore();
    store.get = async () => {
      throw new Error('disk');
    };
    const r = await loadSave(store, pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: true });
    expect(store.data.size).toBe(0);
  });
});
