import { describe, expect, it } from 'vitest';
import { loadTestPack } from '../fixtures/pack';
import { loadBasePack } from '../../../src/core/content';
import { newProgress, PROGRESS_VERSION } from '../../../src/core/progress';
import { defaultTuning } from '../../../src/core/tuning';
import {
  SAVE_CORRUPT_KEY,
  SAVE_KEY,
  SAVE_VERSION,
  createSaver,
  lockedSaver,
  loadSave,
  serialize,
  writeSave,
  type KeyValueStore,
} from '../../../src/core/save';

const pack = loadTestPack();
const real = loadBasePack();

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
    expect(r).toEqual({ progress: newProgress(pack), recovered: false, locked: false });
  });

  it('round-trips progress', async () => {
    const store = memoryStore();
    const p = { ...newProgress(pack), currency: 42, flags: ['a'] };
    await writeSave(store, p);
    expect(store.data.get(SAVE_KEY)).toBe(serialize(p));
    expect(await loadSave(store, pack)).toEqual({ progress: p, recovered: false, locked: false });
  });

  it('backs up corrupt JSON, starts fresh and leaves the main key alone', async () => {
    const store = memoryStore({ [SAVE_KEY]: '{not json' });
    const r = await loadSave(store, pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: true, locked: false });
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

  it('migrates version 1 to current: adds an empty playerName and keeps everything else', async () => {
    const { playerName: _n, ...v1 } = { ...newProgress(pack), version: 1, currency: 9, questsDone: ['q_ch1_hunt1'] };
    const store = memoryStore({ [SAVE_KEY]: JSON.stringify(v1) });
    const r = await loadSave(store, pack);
    expect(r.recovered).toBe(false);
    expect(r.progress).toEqual({ ...v1, version: SAVE_VERSION, playerName: '' });
    expect(store.data.has(SAVE_CORRUPT_KEY)).toBe(false);
  });

  // these use the shipped pack: its cast holds taeho/ijun (joined) and doyun (joins on join_doyun)
  it('migrates version 2 to 3: drops a character whose joins are unmet from roster and party, once', async () => {
    // the real old shape: the old cast kai/ren/doyun/haru/jin, every pack character on the roster
    const old = { ...newProgress(real), version: 2, roster: ['kai', 'ren', 'doyun', 'haru', 'jin'], party: ['kai', 'doyun'] };
    const r = await loadSave(memoryStore({ [SAVE_KEY]: JSON.stringify(old) }), real);
    expect(r.recovered).toBe(false);
    expect(r.progress.version).toBe(SAVE_VERSION);
    expect(r.progress.roster).toEqual(['kai', 'ren', 'haru', 'jin', 'taeho', 'ijun']);
    expect(r.progress.party).toEqual(['taeho', 'ijun']);
  });

  it('keeps a joined character through the 2 to 3 migration and in a v3 save', async () => {
    const joined = { ...newProgress(real), roster: ['taeho', 'ijun', 'doyun'], party: ['taeho', 'doyun'], flags: ['join_doyun'] };
    for (const version of [2, 3]) {
      const r = await loadSave(memoryStore({ [SAVE_KEY]: JSON.stringify({ ...joined, version }) }), real);
      expect(r.progress.roster, `v${version}`).toEqual(['taeho', 'ijun', 'doyun']);
      expect(r.progress.party, `v${version}`).toEqual(['taeho', 'doyun']);
    }
  });

  it('a v3 save is not migrated again: never removes a roster member', async () => {
    const odd = { ...newProgress(real), roster: ['taeho', 'ijun', 'doyun'], party: ['taeho', 'ijun'] };
    const r = await loadSave(memoryStore({ [SAVE_KEY]: JSON.stringify(odd) }), real);
    expect(r.progress.roster).toEqual(['taeho', 'ijun', 'doyun']);
  });

  it('migrates version 3 to 4: nobody tired, every care chance (spec 2026-12-21-lobby-care-overheat)', async () => {
    const { fatigue: _f, careLeft: _c, ...v3 } = { ...newProgress(pack), version: 3 };
    const r = await loadSave(memoryStore({ [SAVE_KEY]: JSON.stringify(v3) }), pack);
    expect(r.recovered).toBe(false);
    expect(r.progress.fatigue).toEqual({});
    expect(r.progress.careLeft).toBe(defaultTuning.careMax);
  });

  it('treats a fatigue that is not numbers as unreadable', async () => {
    const r = await loadSave(memoryStore({ [SAVE_KEY]: JSON.stringify({ ...newProgress(pack), fatigue: { kai: '9' } }) }), pack);
    expect(r.recovered).toBe(true);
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
    expect(r).toEqual({ progress: newProgress(pack), recovered: true, locked: false });
    expect(store.data.get(SAVE_CORRUPT_KEY)).toBe(raw);
  });

  // G-01: a read that throws left the main key unread, so a later save would overwrite the only copy.
  it('locks saving when get() keeps throwing: a new game, nothing written, the main key untouched (G-01)', async () => {
    const store = memoryStore({ [SAVE_KEY]: 'kept' });
    let calls = 0;
    store.get = async () => {
      calls++;
      throw new Error('disk');
    };
    const r = await loadSave(store, pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: true, locked: true });
    expect(calls).toBe(3);
    expect([...store.data.entries()]).toEqual([[SAVE_KEY, 'kept']]);
  });

  it('reads the save when get() fails once and then works (G-01)', async () => {
    const p = { ...newProgress(pack), currency: 500 };
    const store = memoryStore({ [SAVE_KEY]: serialize(p) });
    const get = store.get.bind(store);
    let first = true;
    store.get = async (k) => {
      if (first) {
        first = false;
        throw new Error('busy');
      }
      return get(k);
    };
    expect(await loadSave(store, pack)).toEqual({ progress: p, recovered: false, locked: false });
  });

  it('locks saving when an unreadable save cannot be backed up, so it is never overwritten (G-01)', async () => {
    const store = memoryStore({ [SAVE_KEY]: '{not json' });
    store.set = async () => {
      throw new Error('full');
    };
    const r = await loadSave(store, pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: true, locked: true });
    expect(store.data.get(SAVE_KEY)).toBe('{not json');
  });

  it('starts a new game, not a locked one, when the store answers undefined for a missing save', async () => {
    const store = memoryStore({});
    store.get = async () => undefined as unknown as string | null;
    expect(await loadSave(store, pack)).toEqual({ progress: newProgress(pack), recovered: false, locked: false });
  });

  // G-04: only a missing version means an old (v0) save; any other non-integer is not our file.
  it.each([['"4"', '4'], ['null', null], ['1.5', 1.5]])('treats version %s as unreadable, not as v0 (G-04)', async (_, version) => {
    const raw = JSON.stringify({ ...newProgress(pack), version });
    const store = memoryStore({ [SAVE_KEY]: raw });
    const r = await loadSave(store, pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: true, locked: false });
    expect(store.data.get(SAVE_CORRUPT_KEY)).toBe(raw);
  });

  it.each([
    ['an upgrade level that is not a number', { upgradeLevels: { kai: { atk: '?' } } }],
    ['a negative upgrade level', { upgradeLevels: { kai: { atk: -1 } } }],
    ['a fractional upgrade level', { upgradeLevels: { kai: { atk: 1.5 } } }],
    ['a scene bonus that is not a number', { sceneBonuses: { kai: { hp: 'x' } } }],
    ['an affection that is not finite (1e400 parses to Infinity)', { affection: { kai: 123456789 } }],
  ])('treats %s as unreadable and backs it up (G-04)', async (_, bad) => {
    const raw = serialize({ ...newProgress(pack), ...bad } as never).replace('123456789', '1e400');
    const store = memoryStore({ [SAVE_KEY]: raw });
    const r = await loadSave(store, pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: true, locked: false });
    expect(store.data.get(SAVE_CORRUPT_KEY)).toBe(raw);
  });

  it('starts fresh without backup when get() throws', async () => {
    const store = memoryStore();
    store.get = async () => {
      throw new Error('disk');
    };
    const r = await loadSave(store, pack);
    expect(r).toEqual({ progress: newProgress(pack), recovered: true, locked: true });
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

  // G-02: a failed write left the newest progress only in memory until some later save.
  it('reports failing and recovering, and retries the newest progress after retryMs (G-02)', async () => {
    const store = memoryStore();
    let fail = true;
    const set = store.set.bind(store);
    store.set = async (k, v) => {
      if (fail) throw new Error('QuotaExceededError');
      await set(k, v);
    };
    const status: boolean[] = [];
    const timers: { fn: () => void; ms: number }[] = [];
    const save = createSaver(store, () => {}, {
      onStatus: (ok) => status.push(ok),
      retryMs: 5000,
      schedule: (fn, ms) => timers.push({ fn, ms }),
    });
    const a = { ...newProgress(pack), currency: 500 };
    const b = { ...newProgress(pack), currency: 600 };
    expect(await save(a)).toBe(false);
    expect(await save(b)).toBe(false);
    expect(status).toEqual([false]);
    expect(timers.map((t) => t.ms)).toEqual([5000]); // one retry pending, not one per failure
    fail = false;
    timers[0].fn();
    await Promise.resolve();
    await save.flush();
    expect(store.data.get(SAVE_KEY)).toBe(serialize(b)); // the newest, not the one that failed first
    expect(status).toEqual([false, true]);
  });

  it('keeps retrying while writes fail, and stops once one succeeds (G-02)', async () => {
    const store = memoryStore();
    let fail = true;
    const set = store.set.bind(store);
    store.set = async (k, v) => {
      if (fail) throw new Error('full');
      await set(k, v);
    };
    const timers: (() => void)[] = [];
    const save = createSaver(store, () => {}, { schedule: (fn) => timers.push(fn) });
    await save({ ...newProgress(pack), currency: 1 });
    timers.shift()!();
    await save.flush();
    expect(timers).toHaveLength(1); // failed again: another retry
    const p = { ...newProgress(pack), currency: 2 };
    fail = false;
    expect(await save(p)).toBe(true);
    timers.shift()!();
    await save.flush();
    expect(timers).toHaveLength(0); // already saved: the retry writes nothing and schedules nothing
    expect(store.data.get(SAVE_KEY)).toBe(serialize(p));
  });
});

// Review P-04: a progress holding a value of the wrong type (a pack's flag 1) was written, and the
// next launch could not read it and started over. Such a progress is never written: the last good
// save stays, saving is reported as failing, and the game plays on.
describe('createSaver: a progress that would not load back (P-04)', () => {
  it.each([
    ['a flag that is not text', { flags: [1] }],
    ['a quest that is not text', { questsDone: [7] }],
    ['a seen scene that is not text', { seenScenes: [5] }],
    ['an affection that is not a number', { affection: { kai: '3' } }],
  ])('never writes %s; the last good save stays', async (_, change) => {
    const good = { ...newProgress(pack), currency: 789, playerName: '한결' };
    const store = memoryStore({ [SAVE_KEY]: serialize(good) });
    const warnings: unknown[][] = [];
    const status: boolean[] = [];
    const save = createSaver(store, (...args) => warnings.push(args), { onStatus: (ok) => status.push(ok), schedule: () => {} });
    expect(await save({ ...good, ...(change as object) })).toBe(false);
    expect(store.data.get(SAVE_KEY)).toBe(serialize(good));
    expect(warnings).toHaveLength(1);
    expect(status).toEqual([false]);
    const next = await loadSave(store, pack);
    expect(next.recovered).toBe(false);
    expect(next.progress).toMatchObject({ currency: 789, playerName: '한결' });
  });

  it('writes the next progress that loads back', async () => {
    const store = memoryStore();
    const status: boolean[] = [];
    const save = createSaver(store, () => {}, { onStatus: (ok) => status.push(ok), schedule: () => {} });
    expect(await save({ ...newProgress(pack), flags: [1 as unknown as string] })).toBe(false);
    const p = { ...newProgress(pack), currency: 5 };
    expect(await save(p)).toBe(true);
    expect(store.data.get(SAVE_KEY)).toBe(serialize(p));
    expect(status).toEqual([false, true]);
  });
});

describe('lockedSaver', () => {
  it('never writes and always resolves false (G-01)', async () => {
    const store = memoryStore({ [SAVE_KEY]: 'kept' });
    const save = lockedSaver();
    expect(await save(newProgress(pack))).toBe(false);
    await save.flush();
    expect([...store.data.entries()]).toEqual([[SAVE_KEY, 'kept']]);
  });
});
