// The device's memory of the pool lines it showed lately (platform/lineMemory.ts), read once a
// launch into the game's registry (Boot waits for it: preloadLineRecall), and the line draw the care
// room uses with it (core/lines.ts freshLine: a line not said lately, a "처음" line once). Until the
// store has been read, nothing counts as shown lately; a line remembered before then is stored once
// it has been read.
import type * as Phaser from 'phaser';
import { freshLine, linePool } from '../core/lines';
import type { ContentPack, ScriptLine } from '../core/types';
import { loadLineMemory, type LineRecall } from '../platform/lineMemory';
import { getCtx } from './ctx';

/** The registry key the memory is held under. */
const KEY = 'lineRecall';

type Held = { recall: LineRecall | null; pending: [string, Pick<ScriptLine, 'speaker' | 'text'>][]; ready: Promise<void> };

/**
 * The line memory for this launch; the first call starts reading it from the save store.
 * @example lineRecall(this).memory()['care_talk_taeho']
 */
export function lineRecall(scene: Phaser.Scene): LineRecall {
  let held = scene.registry.get(KEY) as Held | undefined;
  if (!held) {
    const h: Held = { recall: null, pending: [], ready: Promise.resolve() };
    held = h;
    scene.registry.set(KEY, h);
    h.ready = loadLineMemory(getCtx(scene).store, (...args: unknown[]) => console.warn(...args)).then((r) => {
      h.recall = r;
      for (const [id, l] of h.pending) r.remember(id, l);
      h.pending = [];
    });
  }
  const h = held;
  return {
    memory: () => h.recall?.memory() ?? {},
    remember: (id, l) => {
      if (h.recall) h.recall.remember(id, l);
      else h.pending.push([id, l]);
    },
  };
}

/**
 * Reads the line memory into the registry and waits for it (Boot, once the GameCtx is set), so the
 * first line drawn this launch already keeps away from the lines shown before (a "처음" line stays
 * said). Never rejects: an unreadable store reads as nothing remembered.
 * @example await preloadLineRecall(this)
 */
export async function preloadLineRecall(scene: Phaser.Scene): Promise<void> {
  lineRecall(scene);
  await (scene.registry.get(KEY) as Held).ready;
}

/**
 * One line of pool `id` that keeps away from the lines shown lately (core/lines.ts freshLine),
 * remembered as shown; null for an empty or missing pool.
 * @example const line = freshPoolLine(this, ctx.pack, poolId.care('talk', 'taeho'), Math.random)
 */
export function freshPoolLine(scene: Phaser.Scene, pack: ContentPack, id: string, rng: () => number): ScriptLine | null {
  const recall = lineRecall(scene);
  const line = freshLine(linePool(pack, id), recall.memory()[id] ?? [], rng);
  if (line) recall.remember(id, line);
  return line;
}
