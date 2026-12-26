import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { FileStore } from '../core/update';

function toBase64(data: Uint8Array): string {
  let s = '';
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

/** Browser FileStore on IndexedDB: one object store, key = path, value = bytes. */
export function indexedDbStore(dbName = 'funch-files'): FileStore {
  const STORE = 'files';
  let dbp: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    dbp ??= new Promise((res, rej) => {
      const r = indexedDB.open(dbName, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  };
  const tx = async (mode: IDBTransactionMode) => (await open()).transaction(STORE, mode);
  return {
    async read(path) {
      const v = (await req((await tx('readonly')).objectStore(STORE).get(path))) as Uint8Array | undefined;
      return v ?? null;
    },
    async write(path, data) {
      const t = await tx('readwrite');
      t.objectStore(STORE).put(data, path);
      await done(t);
    },
    async remove(path) {
      const t = await tx('readwrite');
      t.objectStore(STORE).delete(path);
      await done(t);
    },
    async rename(from, to) {
      const t = await tx('readwrite');
      const os = t.objectStore(STORE);
      const v = (await req(os.get(from))) as Uint8Array | undefined;
      if (v === undefined) {
        t.abort();
        throw new Error(`rename: missing ${from}`);
      }
      os.put(v, to);
      os.delete(from);
      await done(t);
    },
    async size(path) {
      // The stored value's length: IndexedDB has no size of a value without reading it.
      const v = (await req((await tx('readonly')).objectStore(STORE).get(path))) as Uint8Array | undefined;
      return v?.length ?? null;
    },
  };
}

/** Native FileStore on `@capacitor/filesystem` (Directory.Data), content stored as base64. */
export function capacitorFileStore(): FileStore {
  const directory = Directory.Data;
  const store: FileStore = {
    async read(path) {
      try {
        const r = await Filesystem.readFile({ path, directory });
        return typeof r.data === 'string' ? fromBase64(r.data) : new Uint8Array(await r.data.arrayBuffer());
      } catch {
        return null;
      }
    },
    async write(path, data) {
      await Filesystem.writeFile({ path, directory, data: toBase64(data), recursive: true });
    },
    async remove(path) {
      try {
        await Filesystem.deleteFile({ path, directory });
      } catch {
        /* missing file: no-op */
      }
    },
    async rename(from, to) {
      // Copy then delete the source: the target is overwritten by one write and never deleted first.
      const data = await store.read(from);
      if (data === null) throw new Error(`rename: missing ${from}`);
      await store.write(to, data);
      await store.remove(from);
    },
    async size(path) {
      // Filesystem.stat: the file's size from the file system, nothing crosses the bridge as base64.
      try {
        const info = await Filesystem.stat({ path, directory });
        return info.type === 'file' ? info.size : null;
      } catch {
        return null;
      }
    },
  };
  return store;
}

/** Capacitor FileStore on a native platform, IndexedDB otherwise. */
export function defaultFileStore(): FileStore {
  return Capacitor.isNativePlatform() ? capacitorFileStore() : indexedDbStore();
}
