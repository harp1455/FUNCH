// The lines of the line pools this device showed lately (core/lines.ts LineMemory, critique 28):
// kept in the key-value store under LINE_MEMORY_KEY, apart from the save, so the care room's
// reactions keep away from what was just said across launches. Read once a launch; a failed read
// or write is only warned about (a line may then repeat sooner, nothing else).
import { parseLineMemory, rememberLine, type LineMemory } from '../core/lines';
import type { KeyValueStore } from '../core/save';
import type { ScriptLine } from '../core/types';

/** The key-value store key the line memory is kept under (not part of the save). */
export const LINE_MEMORY_KEY = 'funch.lines';

/** The lines shown lately, and a way to remember one more. */
export type LineRecall = {
  /** The memory as of now (this launch's lines included). */
  memory(): LineMemory;
  /** Remembers `line` as the newest shown of pool `id` and stores the memory (writes go one after another). */
  remember(id: string, line: Pick<ScriptLine, 'speaker' | 'text'>): void;
};

/**
 * The line memory as `store` holds it (unreadable: nothing remembered yet).
 * @example const recall = await loadLineMemory(ctx.store, (...a) => console.warn(...a)); recall.remember('care_talk_taeho', line);
 */
export async function loadLineMemory(store: KeyValueStore, warn: (...args: unknown[]) => void = () => {}): Promise<LineRecall> {
  let memory: LineMemory = {};
  try {
    memory = parseLineMemory(await store.get(LINE_MEMORY_KEY));
  } catch (e) {
    warn('lines: could not read the lines shown lately; a line may repeat sooner', e);
  }
  return memoryRecall(memory, (text) => store.set(LINE_MEMORY_KEY, text), warn);
}

/**
 * A LineRecall over `memory` that writes each change with `write` (in order; a failed write is warned).
 * @example const recall = memoryRecall({}, async () => {}); // nothing stored: a check, or before the store is read
 */
export function memoryRecall(memory: LineMemory, write: (text: string) => Promise<void>, warn: (...args: unknown[]) => void = () => {}): LineRecall {
  let now = memory;
  let writing: Promise<void> = Promise.resolve();
  return {
    memory: () => now,
    remember(id, line) {
      now = rememberLine(now, id, line);
      const text = JSON.stringify(now);
      writing = writing.then(() => write(text)).catch((e: unknown) => warn('lines: could not store the lines shown lately', e));
    },
  };
}
