// The server's picture and sound names for the directive picker, kept on the device per server so
// the picker shows them offline too. Spec: docs/superpowers/specs/2026-12-31-script-editor-polish-design.md §2.3
import type { Assets } from '../core/picks';
import type { Store } from '../store/store';
import type { ServerApi } from './client';

/** How long a kept list is used before the picker fetches it again. */
export const ASSETS_FRESH_MS = 10 * 60 * 1000;

/** A kept list: when it was fetched and the names. */
export type KeptAssets = Assets & { at: number };

const key = (server: string) => `assets:${server}`;

/** The list kept for `server`, or null. */
export async function keptAssets(store: Store, server: string): Promise<KeptAssets | null> {
  const k = await store.kvGet<KeptAssets>(key(server));
  return k && Array.isArray(k.art) && Array.isArray(k.sound) && typeof k.at === 'number' ? k : null;
}

/**
 * The server's names: the kept list while it is fresh (unless `force`), else fetched and kept. When the
 * fetch fails the kept list (or null) comes back with the error, for the screen to say so.
 * @example const { assets } = await serverAssets(store, api, false)
 */
export async function serverAssets(store: Store, api: ServerApi, force: boolean, now = Date.now()): Promise<{ assets: KeptAssets | null; error: string | null }> {
  const kept = await keptAssets(store, api.server);
  if (kept && !force && now - kept.at < ASSETS_FRESH_MS) return { assets: kept, error: null };
  try {
    const got = await api.assets();
    const fresh: KeptAssets = { art: got.art, sound: got.sound, at: now };
    await store.kvPut(key(api.server), fresh);
    return { assets: fresh, error: null };
  } catch (e) {
    return { assets: kept, error: (e as Error).message };
  }
}
