// 메뉴 › 데이터 초기화 (the user's ask, 2026-12-28: a way to wipe what the game kept while testing):
// what a reset takes off this device, what it keeps, and the wipe itself. The reset is the start of
// a new game as on a first launch after the 19+ question: the save goes, and with it the records
// kept beside it that a new game otherwise keeps (the battle guides shown, the season events
// announced, the lines shown lately), so the guides teach again and the notices show again.
// Kept: the player's settings (메뉴 › 설정), the 19+ answer, the content fetched from the server and
// what is known about it, the season clock, the diagnostics, and an unreadable save's backup.
// The caller reloads the page afterwards (GameCtx.resetData), so nothing of the old game stays in
// memory: every screen starts again from Boot.
import { SAVE_KEY, type KeyValueStore } from '../core/save';
import { EVENTS_SEEN_KEY } from './eventsSeen';
import { GUIDES_SEEN_KEY } from './guidesSeen';
import { LINE_MEMORY_KEY } from './lineMemory';

/**
 * The keys a reset takes away, in the order it takes them: the save last, so a reset that stops
 * part way (a failed remove) leaves the game where it was, at worst with a guide or a notice that
 * shows again.
 */
export const RESET_KEYS: readonly string[] = [GUIDES_SEEN_KEY, EVENTS_SEEN_KEY, LINE_MEMORY_KEY, SAVE_KEY];

/**
 * Wipes RESET_KEYS from `store`: first waits for the save writes asked for so far (`flush`), so a
 * write still under way cannot put the old progress back after the save is gone, then removes the
 * keys one after another. Resolves true once all are gone; false (never rejects) when the store
 * cannot remove keys or a remove fails, which is warned about and stops the reset there.
 * @example if (await resetDeviceData(store, () => save.flush())) location.reload();
 */
export async function resetDeviceData(
  store: KeyValueStore,
  flush: () => Promise<void>,
  warn: (...args: unknown[]) => void = () => {},
): Promise<boolean> {
  const remove = store.remove?.bind(store);
  if (!remove) {
    warn('reset: this store cannot take keys away; nothing was reset');
    return false;
  }
  try {
    await flush();
    for (const key of RESET_KEYS) await remove(key);
    return true;
  } catch (e) {
    warn('reset: could not wipe the save; the game is left as it was', e);
    return false;
  }
}
