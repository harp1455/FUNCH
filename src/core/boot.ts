// Which content the game boots with (R10, R20; Task 9 carry): the base pack, merged with the
// installed pack from the distribution server only when the merged pack passes validatePack.
// Anything else — nothing installed, a malformed or invalid pack, a failing or slow loader —
// boots with the base pack, so a bad download can never stop the game. A season event that does
// not pass its own checks is left out of the merged pack with a warning, and the rest of the pack
// is used (spec 2026-12-23-season-events §2.1). No Phaser.
import { mergePacks, validatePack } from './content';
import { dropBadEvents } from './events';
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
  /** Where a rejected pack, or a season event left out, is reported (console.warn in the game). */
  warn: (...args: unknown[]) => void;
};

const LATE = Symbol('late');

/**
 * What packProblems' one line for a pack whose merge or check throws starts with; the engine's
 * message follows in brackets (it can quote the pack, so publishCheck.ts drops it from the public log).
 */
export const PACK_MALFORMED = 'pack: malformed';

/**
 * Why the game would not boot with `installed` over `base`: validatePack's errors for the merged
 * pack, or one line when the merge itself fails (a malformed pack: PACK_MALFORMED and the error's
 * message). Empty = usable. The same test
 * decides at boot (loadContent) and before a download replaces the installed version (P-02).
 * Season events are not part of it: a bad event is left out at boot (loadContent), never the pack.
 * @example updateContent({ ..., check: installed => packProblems(base, installed) })
 */
export function packProblems(base: ContentPack, installed: unknown): string[] {
  if (typeof installed !== 'object' || installed === null || Array.isArray(installed)) return ['pack: not an object'];
  try {
    return validatePack(mergePacks([base, installed as ContentPack]));
  } catch (e) {
    return [`${PACK_MALFORMED} (${e instanceof Error ? e.message : String(e)})`];
  }
}

/**
 * The pack to play with: `base` merged with the installed pack when the merge is valid, else
 * `base` (with one warning naming why). In the merged pack, the season events with problems
 * (events.ts dropBadEvents) are left out, with one warning listing them. Never rejects.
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
  const problems = packProblems(base, installed);
  if (problems.length > 0) {
    warn('content: the installed pack does not validate; using the base pack', problems);
    return base;
  }
  const { pack, warnings } = dropBadEvents(mergePacks([base, installed]));
  if (warnings.length > 0) warn('content: some season events do not validate and are left out', warnings);
  return pack;
}
