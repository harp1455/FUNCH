// On-device storage (spec §6): IndexedDB in the browser and in the app's WebView. Scripts are
// kept as their md text, the single source of truth. Nothing here talks to a network.
import { DEFAULT_SETTINGS, type Settings } from '../core/settings';

export type StoredDoc = { id: string; name: string; md: string; createdAt: number; updatedAt: number };
export type DocMeta = Omit<StoredDoc, 'md'>;
export type Version = { docId: string; at: number; md: string };

export interface Store {
  /** Every doc without its text, newest change first. */
  list(): Promise<DocMeta[]>;
  get(id: string): Promise<StoredDoc | undefined>;
  put(d: StoredDoc): Promise<void>;
  /** Removes the doc and its versions. */
  remove(id: string): Promise<void>;
  /** Saved versions of a doc, newest first. */
  versions(id: string): Promise<Version[]>;
  /** Adds a version and keeps only the newest KEEP_VERSIONS of that doc. */
  addVersion(v: Version): Promise<void>;
  settings(): Promise<Settings>;
  putSettings(s: Settings): Promise<void>;
  /**
   * Writes many docs and the settings in one transaction: all of it lands, or none of it does.
   * A doc that replaces one with other text first keeps that text as a version.
   */
  restoreAll(docs: StoredDoc[], settings: Settings | null, now?: number): Promise<{ added: number; replaced: number }>;
}

export const KEEP_VERSIONS = 10;
const DB_VERSION = 1;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((ok, fail) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

function done(t: IDBTransaction): Promise<void> {
  return new Promise((ok, fail) => {
    t.oncomplete = () => ok();
    t.onerror = () => fail(t.error);
    t.onabort = () => fail(t.error);
  });
}

/**
 * Opens (and on first use creates) the editor's database: stores `docs` (key id),
 * `versions` (auto key, index docId) and `kv` (settings).
 * @example const store = await openStore(); await store.put(doc);
 */
export async function openStore(name = 'funch-script-editor'): Promise<Store> {
  const open = indexedDB.open(name, DB_VERSION);
  open.onupgradeneeded = () => {
    const db = open.result;
    db.createObjectStore('docs', { keyPath: 'id' });
    const v = db.createObjectStore('versions', { autoIncrement: true });
    v.createIndex('docId', 'docId');
    db.createObjectStore('kv');
  };
  const db = await req(open);

  const versionsWithKeys = async (t: IDBTransaction, id: string) => {
    const idx = t.objectStore('versions').index('docId');
    const keys = await req(idx.getAllKeys(IDBKeyRange.only(id)));
    const vals = (await req(idx.getAll(IDBKeyRange.only(id)))) as Version[];
    return vals.map((v, i) => ({ v, key: keys[i] })).sort((a, b) => b.v.at - a.v.at);
  };

  return {
    async list() {
      const t = db.transaction('docs');
      const all = (await req(t.objectStore('docs').getAll())) as StoredDoc[];
      return all.map(({ md: _md, ...meta }) => meta).sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async get(id) {
      return (await req(db.transaction('docs').objectStore('docs').get(id))) as StoredDoc | undefined;
    },
    async put(d) {
      const t = db.transaction('docs', 'readwrite');
      t.objectStore('docs').put(d);
      await done(t);
    },
    async remove(id) {
      const t = db.transaction(['docs', 'versions'], 'readwrite');
      t.objectStore('docs').delete(id);
      for (const { key } of await versionsWithKeys(t, id)) t.objectStore('versions').delete(key);
      await done(t);
    },
    async versions(id) {
      return (await versionsWithKeys(db.transaction('versions'), id)).map(x => x.v);
    },
    async addVersion(v) {
      const t = db.transaction('versions', 'readwrite');
      t.objectStore('versions').add(v);
      const all = await versionsWithKeys(t, v.docId);
      for (const { key } of all.slice(KEEP_VERSIONS)) t.objectStore('versions').delete(key);
      await done(t);
    },
    async settings() {
      const s = (await req(db.transaction('kv').objectStore('kv').get('settings'))) as Partial<Settings> | undefined;
      return { ...DEFAULT_SETTINGS, ...s };
    },
    async putSettings(s) {
      const t = db.transaction('kv', 'readwrite');
      t.objectStore('kv').put(s, 'settings');
      await done(t);
    },
    async restoreAll(docs, settings, now = Date.now()) {
      const t = db.transaction(['docs', 'versions', 'kv'], 'readwrite');
      const finished = done(t);
      let added = 0, replaced = 0;
      try {
        for (const d of docs) {
          const old = (await req(t.objectStore('docs').get(d.id))) as StoredDoc | undefined;
          if (old) {
            replaced += 1;
            if (old.md !== d.md) {
              t.objectStore('versions').add({ docId: d.id, at: now, md: old.md } satisfies Version);
              const all = await versionsWithKeys(t, d.id);
              for (const { key } of all.slice(KEEP_VERSIONS)) t.objectStore('versions').delete(key);
            }
          } else added += 1;
          await req(t.objectStore('docs').put(d));
        }
        if (settings) await req(t.objectStore('kv').put(settings, 'settings'));
      } catch (e) {
        try { t.abort(); } catch { /* already finished */ }
        await finished.catch(() => {});
        throw e;
      }
      await finished;
      return { added, replaced };
    },
  };
}
