// The battle guides shown on this device (spec 2026-12-26-battle-teaching §1), kept in the key-value
// store under GUIDES_SEEN_KEY, apart from the save: a new game or a recovered save does not teach
// the first battles again (메뉴 › 데이터 초기화 takes the key away too: src/platform/resetData.ts),
// and the save format is untouched. Read once a launch; a failed read or
// write is only warned about (a guide may then show again next launch, never twice in one). After a
// failed read, a write first reads the store again and keeps what it holds, and writes nothing when
// that read fails too, so ids stored on an earlier launch are never written over.
import { parseSeenGuides, serializeSeenGuides } from '../core/battleGuide';
import type { KeyValueStore } from '../core/save';

/** The key-value store key the shown guide ids are kept under (not part of the save). */
export const GUIDES_SEEN_KEY = 'funch.guides.seen';

/** The guides shown so far, and a way to add some. */
export type SeenGuides = {
  /** The ids shown so far (this launch's included). */
  ids(): readonly string[];
  /**
   * Adds `ids` to the shown ones at once and stores the list (writes go one after another; a
   * failed one is warned about). Ids already there are not added again; adding none stores nothing.
   */
  add(...ids: string[]): void;
};

/**
 * The shown guides as `store` holds them (unreadable: none yet).
 * @example const seen = await loadSeenGuides(ctx.store, (...a) => console.warn(...a)); seen.add('weak');
 */
export async function loadSeenGuides(store: KeyValueStore, warn: (...args: unknown[]) => void = () => {}): Promise<SeenGuides> {
  let ids: string[] = [];
  // True until the store has been read: the first read failed, and nothing it holds is known yet.
  let unread = false;
  try {
    ids = parseSeenGuides(await store.get(GUIDES_SEEN_KEY));
  } catch (e) {
    unread = true;
    warn('guides: could not read the shown battle guides; they may show again', e);
  }
  let writing: Promise<void> = Promise.resolve();
  return {
    ids: () => ids,
    add(...more) {
      const fresh = [...new Set(more)].filter((id) => !ids.includes(id));
      if (fresh.length === 0) return;
      ids = [...ids, ...fresh];
      writing = writing.then(async () => {
        if (unread) {
          // Keep what the store holds (a throw here warns and writes nothing).
          const held = parseSeenGuides(await store.get(GUIDES_SEEN_KEY));
          unread = false;
          ids = [...held, ...ids.filter((id) => !held.includes(id))];
        }
        await store.set(GUIDES_SEEN_KEY, serializeSeenGuides(ids));
      }).catch((e: unknown) => warn('guides: could not store the shown battle guides', e));
    },
  };
}
