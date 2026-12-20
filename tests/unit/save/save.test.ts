import { describe, expect, it } from 'vitest';
import { loadTestPack } from '../fixtures/pack';
import { newProgress, PROGRESS_VERSION } from '../../../src/core/progress';
import { defaultTuning } from '../../../src/core/tuning';
import {
  SAVE_CORRUPT_KEY,
  SAVE_KEY,
  SAVE_VERSION,
  createSaver,
  loadSave,
  serialize,
  writeSave,
  type KeyValueStore,
} from '../../../src/core/save';

const pack = loadTestPack();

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

  it('migrates version 1 to 2: adds an empty playerName and keeps everything else', async () => {
    const { playerName: _n, ...v1 } = { ...newProgress(pack), version: 1, currency: 9, questsDone: ['q_ch1_hunt1'] };
    const store = memoryStore({ [SAVE_KEY]: JSON.stringify(v1) });
    const r = await loadSave(store, pack);
    expect(r.recovered).toBe(false);
    expect(r.progress).toEqual({ ...v1, version: 2, playerName: '' });
    expect(store.data.has(SAVE_CORRUPT_KEY)).toBe(false);
  });

  it('treats a non-string playerName as unreadable', async () => {
    const raw = JSON.stringify({ ...newProgress(pack), playerName: 7 });
    const r = await loadSave(memoryStore({ [SAVE_KEY]: raw }), pack);
    expect(r.recovered).toBe(true);
  });

  it('drops party ids the pack does not know but keeps them in the roster (a pack missing at this boot can come back)', async () => {
    const base = newProgress(pack);
    const p = { ...base, party: [...base.party, 'ghost'], roster: [...base.roster, 'ghost'] };
    const r = await loadSave(memoryStore({ [SAVE_KEY]: serialize(p) }), pack);
    expect(r.recovered).toBe(false);
    expect(r.progress.party).toEqual(base.party);
    expect(r.progress.roster).toEqual([...base.roster, 'ghost']);
  });

  it('adds the pack characters a saved roster lacks, in pack order, after the saved ones', async () => {
    const base = newProgress(pack);
    const [first, second, ...rest] = base.roster;
    const p = { ...base, roster: [second, 'ghost', first] };
    const r = await loadSave(memoryStore({ [SAVE_KEY]: serialize(p) }), pack);
    expect(r.progress.roster).toEqual([second, 'ghost', first, ...rest]);
  });

  it('refills an empty party with the joined characters, up to partyMax', async () => {
    const base = newProgress(pack);
    const p = { ...base, party: ['ghost'], roster: ['ghost', ...base.roster.slice(1)] };
    const r = await loadSave(memoryStore({ [SAVE_KEY]: serialize(p) }), pack);
    expect(r.progress.party).toEqual(Object.keys(pack.characters).slice(0, defaultTuning.partyMax));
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

describe('createSaver', () => {
  it('writes each progress in call order', async () => {
    const store = memoryStore();
    const save = createSaver(store, () => {});
    const a = { ...newProgress(pack), currency: 1 };
    const b = { ...newProgress(pack), currency: 2 };
    await Promise.all([save(a), save(b)]);
    expect(store.data.get(SAVE_KEY)).toBe(serialize(b));
  });

  it('resolves false on a failed write, warns only once, and keeps saving afterwards', async () => {
    const store = memoryStore();
    let fail = true;
    const set = store.set.bind(store);
    store.set = async (k, v) => {
      if (fail) throw new Error('QuotaExceededError');
      await set(k, v);
    };
    const warnings: unknown[] = [];
    const save = createSaver(store, (...args) => warnings.push(args));
    expect(await save(newProgress(pack))).toBe(false);
    expect(await save(newProgress(pack))).toBe(false);
    expect(warnings).toHaveLength(1);
    fail = false;
    const p = { ...newProgress(pack), currency: 3 };
    expect(await save(p)).toBe(true);
    expect(store.data.get(SAVE_KEY)).toBe(serialize(p));
  });
});
