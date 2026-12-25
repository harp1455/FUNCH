// Vitest: which content the game boots with (R10/R20). The installed pack joins the base pack
// only when the merged pack passes validatePack; anything else falls back to the base pack with
// a warning, and boot never waits longer than the given timeout.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SERVER_SCRIPTS_KEY, loadContent, loadPlayingContent, packProblems, withTimeout } from '../../../src/core/boot';
import type { KeyValueStore } from '../../../src/core/save';
import { scriptHash } from '../../../src/core/standIn';
import { loadTestPack } from '../fixtures/pack';
import type { ContentPack } from '../../../src/core/types';

const base = loadTestPack();

/** A tiny pack that only replaces kai_adult_1's script (the form the handoff guide recommends). */
function scriptOnlyPack(): ContentPack {
  return {
    id: 'adult', version: '1.0.0', characters: {}, skills: {}, enemies: {}, augments: {}, runs: {},
    scenes: {}, chapters: {}, upgrades: [],
    scripts: { kai_adult_1: [{ text: '[성인 장면 더미 1단계 교체]', end: true }] },
  };
}

function collect(): { warn: (...args: unknown[]) => void; calls: unknown[][] } {
  const calls: unknown[][] = [];
  return { calls, warn: (...args) => calls.push(args) };
}

afterEach(() => { vi.useRealTimers(); });

describe('loadContent', () => {
  it('is the base pack when nothing is installed', async () => {
    const log = collect();
    const pack = await loadContent({ base, loadInstalled: async () => null, timeoutMs: 1000, warn: log.warn });
    expect(pack).toEqual(base);
    expect(log.calls).toEqual([]);
  });

  it('merges a valid installed pack over the base pack', async () => {
    const pack = await loadContent({ base, loadInstalled: async () => scriptOnlyPack(), timeoutMs: 1000, warn: () => {} });
    expect(pack.id).toBe('adult');
    expect(pack.scripts.kai_adult_1).toEqual([{ text: '[성인 장면 더미 1단계 교체]', end: true }]);
    expect(pack.characters).toEqual(base.characters);
  });

  it('keeps the base pack and warns with the errors when the merged pack is invalid', async () => {
    const bad = scriptOnlyPack();
    bad.scenes.broken = { id: 'broken', kind: 'adult', requires: [{ kind: 'quest', id: 'q_nowhere' }], script: 'kai_adult_1', onComplete: {} };
    const log = collect();
    const pack = await loadContent({ base, loadInstalled: async () => bad, timeoutMs: 1000, warn: log.warn });
    expect(pack).toEqual(base);
    expect(log.calls).toHaveLength(1);
    expect(JSON.stringify(log.calls[0])).toContain("unknown quest 'q_nowhere'");
  });

  it('keeps the base pack when the installed pack is malformed or the loader fails', async () => {
    const malformed = { id: 'adult', version: '1.0.0' } as unknown as ContentPack;
    for (const loadInstalled of [async () => malformed, async () => { throw new Error('disk'); }]) {
      const log = collect();
      expect(await loadContent({ base, loadInstalled, timeoutMs: 1000, warn: log.warn })).toEqual(base);
      expect(log.calls).toHaveLength(1);
    }
  });

  it('keeps the base pack when the installed pack does not arrive in time', async () => {
    vi.useFakeTimers();
    const log = collect();
    const result = loadContent({ base, loadInstalled: () => new Promise(() => {}), timeoutMs: 50, warn: log.warn });
    await vi.advanceTimersByTimeAsync(50);
    expect(await result).toEqual(base);
    expect(log.calls).toHaveLength(1);
  });
});

describe('packProblems (P-02: the same test before a download replaces the installed pack)', () => {
  it('is empty for a pack the game can boot with, and lists validatePack errors otherwise', () => {
    expect(packProblems(base, scriptOnlyPack())).toEqual([]);
    const bad = scriptOnlyPack();
    bad.scenes.ch1_intro = { ...base.scenes.ch1_intro, script: 'absent' };
    expect(packProblems(base, bad)).toContain("scenes.ch1_intro.script: unknown script 'absent'");
  });

  // Review P-04, as reported: one scene copied with setFlags [1] passed, was installed, and its
  // flag made the next launch's save unreadable.
  it('rejects an installed pack whose scene sets a flag that is not text (P-04)', () => {
    const scene = { ...structuredClone(base.scenes.ch1_intro), onComplete: { setFlags: [1 as unknown as string] } };
    const installed = { scenes: { ch1_intro: scene }, upgrades: [] };
    expect(packProblems(base, installed)).toEqual(['scenes.ch1_intro.onComplete.setFlags: not a list of flags']);
  });

  // Review P-05, as reported: a pack script with "exit": 1 passed, and the title's 시작 stopped on
  // "number 1 is not iterable" when the story stage walked it.
  it('rejects an installed pack whose script line has an exit that is not a list (P-05)', () => {
    const installed = { scripts: { prologue_world: [{ text: 'test', exit: 1 }] }, upgrades: [] };
    expect(packProblems(base, installed)).toEqual(['scripts.prologue_world.exit: line 0 is not a list of characters (or * for everyone)']);
  });

  it('names a pack that is not an object or cannot be merged', () => {
    expect(packProblems(base, null)).toEqual(['pack: not an object']);
    expect(packProblems(base, [1])).toEqual(['pack: not an object']);
    // No `upgrades` list: the merge itself throws.
    expect(packProblems(base, { id: 'adult', version: '1.0.0' })).toEqual([expect.stringMatching(/^pack: malformed \(/)]);
  });
});

describe('withTimeout', () => {
  it('gives the value when it comes first and the fallback when the time runs out first', async () => {
    vi.useFakeTimers();
    expect(await withTimeout(Promise.resolve(1), 10, 0)).toBe(1);
    const late = withTimeout(new Promise<number>(() => {}), 10, 0);
    await vi.advanceTimersByTimeAsync(10);
    expect(await late).toBe(0);
  });
});

/** A store in memory, as the game's key-value store. */
function memoryStore(init: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...init };
  return { data, get: async (k) => data[k] ?? null, set: async (k, v) => { data[k] = v; } };
}

describe('loadPlayingContent (critique 새1)', () => {
  const opts = { base, timeoutMs: 1000, warn: () => {} };

  it('marks no scene on a build with no content server, and takes off a mark a pack carries', async () => {
    // Arrange
    const store = memoryStore();
    const carrying = { ...scriptOnlyPack(), scenes: { ch1_intro: { ...structuredClone(base.scenes.ch1_intro), standIn: 'missing' as const } } };

    // Act
    const { pack, source } = await loadPlayingContent({ ...opts, loadInstalled: async () => null, hasServer: false, store });
    const carried = await loadPlayingContent({ ...opts, loadInstalled: async () => carrying, hasServer: false, store });

    // Assert
    expect(source).toBe('local');
    expect(Object.values(pack.scenes).filter((s) => s.standIn)).toEqual([]);
    expect(Object.values(carried.pack.scenes).filter((s) => s.standIn)).toEqual([]);
    expect(store.data).toEqual({});
  });

  it('with the installed pack, marks the adult scenes it gives no script for, and keeps its scripts\' fingerprints', async () => {
    // Arrange
    const store = memoryStore();

    // Act
    const { pack, source } = await loadPlayingContent({ ...opts, loadInstalled: async () => scriptOnlyPack(), hasServer: true, store });

    // Assert
    expect(source).toBe('installed');
    expect(pack.scenes.kai_adult_1.standIn).toBeUndefined();
    expect(pack.scenes.kai_adult_2.standIn).toBe('missing');
    expect(pack.scenes.ch1_intro.standIn).toBeUndefined();
    expect(JSON.parse(store.data[SERVER_SCRIPTS_KEY])).toEqual({ kai_adult_1: scriptHash(scriptOnlyPack().scripts.kai_adult_1) });
  });

  it('falling back to the base pack, marks what the last installed pack gave otherwise as unloaded and keeps what it kept', async () => {
    // Arrange: the server gave its own kai_adult_1 and ch1_intro, and kai_adult_2 just as the repository has it
    const kept = { kai_adult_1: scriptHash(scriptOnlyPack().scripts.kai_adult_1), ch1_intro: 'another text', kai_adult_2: scriptHash(base.scripts.kai_adult_2) };
    const store = memoryStore({ [SERVER_SCRIPTS_KEY]: JSON.stringify(kept) });

    // Act
    const { pack, source } = await loadPlayingContent({ ...opts, loadInstalled: async () => { throw new Error('unreadable'); }, hasServer: true, store });

    // Assert
    expect(source).toBe('fallback');
    expect(pack.scenes.kai_adult_1.standIn).toBe('unloaded');
    expect(pack.scenes.ch1_intro.standIn).toBe('unloaded');
    expect(pack.scenes.kai_adult_2.standIn).toBeUndefined();
    expect(JSON.parse(store.data[SERVER_SCRIPTS_KEY])).toEqual(kept);
  });

  it('reads a kept value that is not an object of text as none (the list an earlier build of this change kept too), and boots when the store fails', async () => {
    // Arrange
    const broken = memoryStore({ [SERVER_SCRIPTS_KEY]: '{"a":1}' });
    const list = memoryStore({ [SERVER_SCRIPTS_KEY]: '["ch1_intro"]' });
    const failing: KeyValueStore = { get: async () => { throw new Error('no store'); }, set: async () => { throw new Error('no store'); } };

    // Act
    const a = await loadPlayingContent({ ...opts, loadInstalled: async () => null, hasServer: true, store: broken });
    const c = await loadPlayingContent({ ...opts, loadInstalled: async () => null, hasServer: true, store: list });
    const b = await loadPlayingContent({ ...opts, loadInstalled: async () => scriptOnlyPack(), hasServer: true, store: failing });

    // Assert
    expect(a.pack.scenes.ch1_intro.standIn).toBeUndefined();
    expect(a.pack.scenes.kai_adult_1.standIn).toBe('missing');
    expect(c.pack.scenes.ch1_intro.standIn).toBeUndefined();
    expect(b.source).toBe('installed');
  });
});
