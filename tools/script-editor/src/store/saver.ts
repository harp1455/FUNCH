// Autosave that never forgets a failed write (GPT review E-01): what the store holds and what is
// waiting to be written are kept apart, so a write that failed is tried again, also after the
// editor closed, until it lands or the doc is deleted.
import type { StoredDoc } from './store';

export type SaveState = 'saved' | 'failed';

export type Saver = {
  /** Writes `md` unless the store already holds it. A failed write stays waiting and is retried. */
  save(md: string, name: string): Promise<void>;
  /** The doc as last written to the store. */
  readonly written: StoredDoc;
  /** Stops writing and retrying (the doc was deleted). */
  stop(): void;
};

/**
 * One saver per open doc. Writes run one after another, newest text last.
 * @example const saver = makeSaver(d => store.put(d), stored, s => s === 'failed' && warn()); await saver.save(md, title);
 */
export function makeSaver(
  put: (d: StoredDoc) => Promise<void>, first: StoredDoc, onState: (s: SaveState) => void,
  retryMs = 3000, now: () => number = Date.now,
): Saver {
  let written = first;
  let want: StoredDoc | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let chain: Promise<void> = Promise.resolve();

  const attempt = async (): Promise<void> => {
    const d = want;
    if (!d || stopped) return;
    try {
      await put(d);
      written = d;
      if (want === d) want = null;
      onState('saved');
    } catch {
      onState('failed');
      if (!timer && !stopped) timer = setTimeout(() => { timer = null; void run(); }, retryMs);
    }
  };
  const run = (): Promise<void> => (chain = chain.then(attempt));

  return {
    save(md, name) {
      if (stopped || (!want && md === written.md && name === written.name)) return chain;
      if (!want || want.md !== md || want.name !== name) want = { ...written, md, name, updatedAt: now() };
      return run();
    },
    get written() { return written; },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
