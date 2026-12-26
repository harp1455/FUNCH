// Vitest: the care room's line memory is read before the first line of a launch is drawn (Boot
// waits for preloadLineRecall), so a "처음" line said in an earlier launch is not said again.
import { describe, expect, it } from 'vitest';
import type * as Phaser from 'phaser';
import { lineKey } from '../../../src/core/lines';
import type { KeyValueStore } from '../../../src/core/save';
import type { ContentPack, ScriptLine } from '../../../src/core/types';
import { LINE_MEMORY_KEY } from '../../../src/platform/lineMemory';
import { CTX_KEY } from '../../../src/scenes/ctx';
import { freshPoolLine, preloadLineRecall } from '../../../src/scenes/lineRecall';

const POOL = 'care_talk_kai';
const FIRST: ScriptLine = { speaker: 'kai', text: '이런 얘기는 처음이네.' };
const B: ScriptLine = { speaker: 'kai', text: '들어 줘서 고맙다.' };
/** A pack holding only the one line pool the draws read. */
const pack = { scripts: { [POOL]: [FIRST, B] } } as unknown as ContentPack;

/** A key-value store with `held` in it whose reads answer on a later turn, as a device store does. */
function slowStore(held: Record<string, string>): KeyValueStore & { data: Record<string, string> } {
  const data = { ...held };
  return {
    data,
    get: (k) => new Promise((ok) => setTimeout(() => ok(data[k] ?? null), 5)),
    set: async (k, v) => { data[k] = v; },
  };
}

/** A new launch: a fresh registry holding only the game context's store. */
function launch(store: KeyValueStore): Phaser.Scene {
  const registry = new Map<string, unknown>([[CTX_KEY, { store }]]);
  return { registry: { get: (k: string) => registry.get(k), set: (k: string, v: unknown) => registry.set(k, v) } } as unknown as Phaser.Scene;
}

describe('preloadLineRecall', () => {
  it('makes the first draw of a launch keep away from the lines an earlier launch showed', async () => {
    // Arrange: the device already said the "처음" line in an earlier launch.
    const store = slowStore({ [LINE_MEMORY_KEY]: JSON.stringify({ [POOL]: [lineKey(FIRST)] }) });
    const scene = launch(store);

    // Act: Boot waits for the read, then the care room draws.
    await preloadLineRecall(scene);
    const line = freshPoolLine(scene, pack, POOL, () => 0);

    // Assert: the other line, not the "처음" one again.
    expect(line?.text).toBe(B.text);
  });

  it('starts from nothing remembered when the store cannot be read', async () => {
    const broken: KeyValueStore = { get: () => Promise.reject(new Error('no store')), set: async () => {} };
    const scene = launch(broken);
    await expect(preloadLineRecall(scene)).resolves.toBeUndefined();
    expect(freshPoolLine(scene, pack, POOL, () => 0)?.text).toBe(FIRST.text);
  });
});
