// The season events the lobby has announced on this device (the new-event notice, spec D10), kept
// in the key-value store under EVENTS_SEEN_KEY, apart from the save: a new game or a recovered
// save does not announce an event again (메뉴 › 데이터 초기화 takes the key away too). Read once a launch; a failed read or write is only warned
// about (the notice may then show again next launch, never twice in one).
import { parseSeenEvents, serializeSeenEvents } from '../core/eventNotice';
import type { KeyValueStore } from '../core/save';

/** The key-value store key the announced event ids are kept under (not part of the save). */
export const EVENTS_SEEN_KEY = 'funch.events.seen';

/** The announced events, and a way to add one. */
export type SeenEvents = {
  /** The ids announced so far (this launch's included). */
  ids(): readonly string[];
  /**
   * Adds `id` to the announced ones at once and stores the list (writes go one after another; a
   * failed one is warned about). Adding one already there does nothing.
   */
  add(id: string): void;
};

/**
 * The announced events as `store` holds them (unreadable: none yet).
 * @example const seen = await loadSeenEvents(ctx.store, (...a) => console.warn(...a)); seen.add('winter');
 */
export async function loadSeenEvents(store: KeyValueStore, warn: (...args: unknown[]) => void = () => {}): Promise<SeenEvents> {
  let ids: string[] = [];
  try {
    ids = parseSeenEvents(await store.get(EVENTS_SEEN_KEY));
  } catch (e) {
    warn('events: could not read the announced events; any open one may be announced again', e);
  }
  let writing: Promise<void> = Promise.resolve();
  return {
    ids: () => ids,
    add(id) {
      if (ids.includes(id)) return;
      ids = [...ids, id];
      const text = serializeSeenEvents(ids);
      writing = writing.then(() => store.set(EVENTS_SEEN_KEY, text)).catch((e: unknown) => warn('events: could not store the announced events', e));
    },
  };
}
