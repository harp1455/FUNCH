// On-device storage (spec §6): IndexedDB in the browser and in the app's WebView. Scripts are
// kept as their md text, the single source of truth. Nothing here talks to a network. The `kv`
// store also holds the script server's address and key and each doc's server link
// (docs/superpowers/specs/2026-12-21-script-server-design.md §7), which backups leave out.
import { DEFAULT_SETTINGS, type Settings } from '../core/settings';

export type StoredDoc = { id: string; name: string; md: string; createdAt: number; updatedAt: number };
export type DocMeta = Omit<StoredDoc, 'md'>;
export type Version = { docId: string; at: number; md: string };
/** ok = written; conflict = the store held something else, `d` was kept as a version; gone = no such doc. */
export type PutResult = 'ok' | 'conflict' | 'gone';
/**
 * A doc's tie to a file on a script server (docs/superpowers/specs/2026-12-21-script-server-design.md §7):
 * which server (its address), the file name, the server version the doc came from (etag) and the
 * text it had then (base). Links made before servers were told apart have no `server` (review E-11).
 */
export type Link = { server?: string; name: string; etag: string; base: string };

export interface Store {
  /** Every doc without its text, newest change first. */
  list(): Promise<DocMeta[]>;
  get(id: string): Promise<StoredDoc | undefined>;
  put(d: StoredDoc): Promise<void>;
  /**
   * Writes `d` only while the store still holds `base` (same text, name and time), checked in the
   * same transaction, so a write that waited cannot land on top of a newer one (review E-07). On a
   * conflict `d.md` is kept as a version of the doc instead; a deleted doc is left deleted.
   */
  putIf(d: StoredDoc, base: StoredDoc, now?: number): Promise<PutResult>;
  /**
   * Writes doc `d` and its server link in one transaction, only while the store still holds what
   * the caller read before asking the server (review E-09): the doc as `base` (undefined: no such
   * doc) and its link as `baseLink` (undefined: none). A new doc is refused while another doc is
   * tied to the same file of the same server. On 'conflict' or 'gone' nothing is written.
   */
  putLinked(d: StoredDoc, link: Link, base: StoredDoc | undefined, baseLink: Link | undefined): Promise<PutResult>;
  /** Change only the link, provided its document still exists and the link has not moved on. */
  updateLink(id: string, link: Link | undefined, expected: Link | undefined): Promise<PutResult>;
  /** Removes the doc, its versions and its server link. */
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
  /** A value of the `kv` store other than the settings, or undefined. */
  kvGet<T>(key: string): Promise<T | undefined>;
  /** Writes a `kv` value; undefined deletes it. */
  kvPut(key: string, value: unknown): Promise<void>;
  /** Every `kv` entry whose key starts with `prefix`, by key. */
  kvEntries<T>(prefix: string): Promise<[string, T][]>;
}

/** The kv key of a doc's server link. */
export const linkKey = (docId: string) => `link:${docId}`;

export const KEEP_VERSIONS = 10;

const sameDoc = (a: StoredDoc | undefined, b: StoredDoc | undefined) =>
  a === b || (!!a && !!b && a.md === b.md && a.name === b.name && a.updatedAt === b.updatedAt);
const sameLink = (a: Link | undefined, b: Link | undefined) =>
  a === b || (!!a && !!b && a.server === b.server && a.name === b.name && a.etag === b.etag && a.base === b.base);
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
    async putIf(d, base, now = Date.now()) {
      const t = db.transaction(['docs', 'versions'], 'readwrite');
      const finished = done(t);
      const cur = (await req(t.objectStore('docs').get(d.id))) as StoredDoc | undefined;
      let r: PutResult;
      if (!cur) r = 'gone';
      else if (cur.md !== base.md || cur.name !== base.name || cur.updatedAt !== base.updatedAt) {
        r = 'conflict';
        if (cur.md !== d.md) {
          t.objectStore('versions').add({ docId: d.id, at: now, md: d.md } satisfies Version);
          const all = await versionsWithKeys(t, d.id);
          for (const { key } of all.slice(KEEP_VERSIONS)) t.objectStore('versions').delete(key);
        }
      } else {
        t.objectStore('docs').put(d);
        r = 'ok';
      }
      await finished;
      return r;
    },
    async putLinked(d, link, base, baseLink) {
      const t = db.transaction(['docs', 'kv'], 'readwrite');
      const finished = done(t);
      const docs = t.objectStore('docs'), kv = t.objectStore('kv');
      const cur = (await req(docs.get(d.id))) as StoredDoc | undefined;
      const curLink = (await req(kv.get(linkKey(d.id)))) as Link | undefined;
      let r: PutResult = 'ok';
      if (base && !cur) r = 'gone';
      else if (!sameDoc(cur, base) || !sameLink(curLink, baseLink)) r = 'conflict';
      else if (!base) {
        const links = (await req(kv.getAll(IDBKeyRange.bound('link:', 'link:\uffff')))) as Link[];
        if (links.some(l => l.server === link.server && l.name === link.name)) r = 'conflict';
      }
      if (r === 'ok') {
        docs.put(d);
        kv.put(link, linkKey(d.id));
      }
      await finished;
      return r;
    },
    async updateLink(id, link, expected) {
      const t = db.transaction(['docs', 'kv'], 'readwrite');
      const finished = done(t);
      const docs = t.objectStore('docs'), kv = t.objectStore('kv'), key = linkKey(id);
      const current = (await req(kv.get(key))) as Link | undefined;
      let result: PutResult = 'ok';
      if (await req(docs.getKey(id)) === undefined) {
        // Also heal a stale link left by an older editor, without racing a new download.
        if (current) kv.delete(key);
        result = 'gone';
      } else if (!sameLink(current, expected)) result = 'conflict';
      else if (link) kv.put(link, key);
      else kv.delete(key);
      await finished;
      return result;
    },
    async remove(id) {
      const t = db.transaction(['docs', 'versions', 'kv'], 'readwrite');
      t.objectStore('docs').delete(id);
      t.objectStore('kv').delete(linkKey(id));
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
    async kvGet<T>(key: string) {
      return (await req(db.transaction('kv').objectStore('kv').get(key))) as T | undefined;
    },
    async kvPut(key, value) {
      const t = db.transaction('kv', 'readwrite');
      if (value === undefined) t.objectStore('kv').delete(key);
      else t.objectStore('kv').put(value, key);
      await done(t);
    },
    async kvEntries<T>(prefix: string) {
      const st = db.transaction('kv').objectStore('kv');
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      const [keys, vals] = await Promise.all([req(st.getAllKeys(range)), req(st.getAll(range))]);
      return keys.map((k, i) => [String(k), vals[i] as T] as [string, T]);
    },
  };
}
