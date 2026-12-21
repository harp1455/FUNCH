// Autosave that never forgets a failed write (GPT review E-01) and never lets a late write land on
// top of a newer one (E-07). What the store holds and what is waiting to be written are kept apart,
// so a write that failed is tried again, also after the editor closed. Each write only lands while
// the store still holds what this saver wrote last; when something else wrote the doc meanwhile (a
// restore, another tab) the waiting text is kept as a version instead, and a deleted doc stays deleted.
// One doc has one saver for the whole app: an editor that opens a doc with a write still waiting
// takes that saver over and shows its text.
import type { PutResult, StoredDoc } from './store';

/** saved = written; failed = will try again; conflict = someone else wrote the doc, so this text became a version. */
export type SaveState = 'saved' | 'failed' | 'conflict';

export type Saver = {
  /** Writes `md` unless the store already holds it. A failed write stays waiting and is retried. */
  save(md: string, name: string): Promise<void>;
  /** The doc as last written to the store. */
  readonly written: StoredDoc;
  /** The doc still waiting to be written (a write failed), or null. */
  readonly pending: StoredDoc | null;
  /** True once stopped: deleted, written over by something else, or stop(). */
  readonly stopped: boolean;
  /** Told the outcome of each write. The editor showing the doc sets it. */
  onState: (s: SaveState) => void;
  /** Stops writing and retrying. */
  stop(): void;
};

/** Writes `d` only while the store holds `base`, see Store.putIf. */
export type PutIf = (d: StoredDoc, base: StoredDoc) => Promise<PutResult>;

/**
 * A saver for one doc. Writes run one after another, newest text last.
 * @example const saver = makeSaver((d, base) => store.putIf(d, base), stored, s => s === 'failed' && warn()); await saver.save(md, title);
 */
export function makeSaver(
  put: PutIf, first: StoredDoc, onState: (s: SaveState) => void,
  retryMs = 3000, now: () => number = Date.now,
): Saver {
  let written = first;
  let want: StoredDoc | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let chain: Promise<void> = Promise.resolve();

  const self: Saver = {
    save(md, name) {
      if (stopped || (!want && md === written.md && name === written.name)) return chain;
      if (!want || want.md !== md || want.name !== name) want = { ...written, md, name, updatedAt: now() };
      return run();
    },
    get written() { return written; },
    get pending() { return want; },
    get stopped() { return stopped; },
    onState,
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };

  const attempt = async (): Promise<void> => {
    const d = want;
    if (!d || stopped) return;
    try {
      const r = await put(d, written);
      if (r === 'ok') {
        written = d;
        if (want === d) want = null;
        self.onState('saved');
        return;
      }
      // the doc was deleted, or written by something else: never write over that (review E-07)
      want = null;
      self.stop();
      if (r === 'conflict') self.onState('conflict');
    } catch {
      self.onState('failed');
      if (!timer && !stopped) timer = setTimeout(() => { timer = null; void run(); }, retryMs);
    }
  };
  const run = (): Promise<void> => (chain = chain.then(attempt));
  return self;
}

const same = (a: StoredDoc, b: StoredDoc) => a.md === b.md && a.name === b.name && a.updatedAt === b.updatedAt;
const shared = new Map<string, Saver>();

/**
 * The saver for a doc being opened, as the store holds it (`stored`). A saver of this doc that still
 * has text waiting, and whose last write is what the store holds, is taken over: its text is the
 * newest (show `pending ?? written`). Otherwise `make` makes a new one; an older saver left with
 * waiting text keeps retrying and, finding the doc changed, keeps that text as a version.
 * @example const s = saverFor(stored, first => makeSaver(put, first, () => {})); show(s.pending ?? s.written);
 */
export function saverFor(stored: StoredDoc, make: (first: StoredDoc) => Saver): Saver {
  const old = shared.get(stored.id);
  if (old && !old.stopped && old.pending && same(old.written, stored)) return old;
  const s = make(stored);
  shared.set(stored.id, s);
  return s;
}

/** Stops and forgets the saver of a doc that is being deleted. */
export function dropSaver(id: string): void {
  shared.get(id)?.stop();
  shared.delete(id);
}
