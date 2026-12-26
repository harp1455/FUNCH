// The 19+ question (critique 45): asked once on a device, before anything is fetched. The answer
// is a device value apart from the save, so starting a new game does not ask again. Only yes is
// kept: no keeps asking. The screen is src/scenes/adultGate.ts.
// Pure apart from the injected store: no Phaser, no DOM.
import type { KeyValueStore } from './save';

/** Device key: '1' once the player has said they are 19 or older. */
export const ADULT_KEY = 'funch.adult';

/**
 * Whether this device has answered yes. `seam` is the checks' own switch (window.__funchAdult,
 * never set by the game): exactly true counts as answered. A value that cannot be read asks again.
 * @example if (!(await adultConfirmed(store, window.__funchAdult))) await askAdult(this, theme, store);
 */
export async function adultConfirmed(store: KeyValueStore, seam?: boolean): Promise<boolean> {
  if (seam === true) return true;
  try {
    return (await store.get(ADULT_KEY)) === '1';
  } catch {
    return false;
  }
}

/**
 * Keeps the yes on the device. Resolves once the write has finished (a reload right after must
 * not ask again): true when it was kept, false when it could not be (said through `warn`; the
 * launch goes on and the next one asks again).
 * @example await confirmAdult(store);
 */
export async function confirmAdult(
  store: KeyValueStore,
  warn: (...args: unknown[]) => void = console.warn,
): Promise<boolean> {
  try {
    await store.set(ADULT_KEY, '1');
    return true;
  } catch (e) {
    warn(`adult check: the answer could not be kept; it is asked again at the next launch: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}
