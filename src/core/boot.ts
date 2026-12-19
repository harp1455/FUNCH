// Which content the game boots with (R10, R20; Task 9 carry): the base pack, merged with the
// installed pack from the distribution server only when the merged pack passes validatePack.
// Anything else — nothing installed, a malformed or invalid pack, a failing or slow loader —
// boots with the base pack, so a bad download can never stop the game. No Phaser.
import { mergePacks, validatePack } from './content';
import type { ContentPack } from './types';

/**
 * `p`'s value, or `fallback` if `p` has not settled within `ms`. A rejection passes through.
 * @example await withTimeout(loadInstalledPack(files, 'adult'), tuning.packLoadTimeoutMs, null)
 */
export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e: unknown) => { clearTimeout(timer); reject(e); },
    );
  });
}

/** What loadContent needs; injected so it is tested without a file store. */
export type LoadContentOptions = {
  /** The repository's base pack (loadBasePack()). */
  base: ContentPack;
  /** Reads the installed pack, e.g. `() => loadInstalledPack(defaultFileStore(), packId)`; null when none. */
  loadInstalled: () => Promise<ContentPack | null>;
  /** The longest wait for `loadInstalled` (config packLoadTimeoutMs). */
  timeoutMs: number;
  /** Where a rejected pack is reported (console.warn in the game). */
  warn: (...args: unknown[]) => void;
};

const LATE = Symbol('late');

/**
 * The pack to play with: `base` merged with the installed pack when the merge is valid, else
 * `base` (with one warning naming why). Never rejects.
 * @example const pack = await loadContent({ base: loadBasePack(), loadInstalled, timeoutMs, warn: console.warn });
 */
export async function loadContent(opts: LoadContentOptions): Promise<ContentPack> {
  const { base, warn } = opts;
  let installed: ContentPack | null | typeof LATE;
  try {
    installed = await withTimeout<ContentPack | null | typeof LATE>(opts.loadInstalled(), opts.timeoutMs, LATE);
  } catch (e) {
    warn('content: could not read the installed pack; using the base pack', e);
    return base;
  }
  if (installed === LATE) {
    warn(`content: the installed pack took over ${opts.timeoutMs} ms; using the base pack`);
    return base;
  }
  if (installed === null) return base;
  try {
    const merged = mergePacks([base, installed]);
    const errors = validatePack(merged);
    if (errors.length > 0) {
      warn('content: the installed pack does not validate; using the base pack', errors);
      return base;
    }
    return merged;
  } catch (e) {
    warn('content: the installed pack is malformed; using the base pack', e);
    return base;
  }
}
