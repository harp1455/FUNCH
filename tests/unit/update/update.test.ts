import { describe, expect, it } from 'vitest';
import {
  applyUpdate,
  compareVersions,
  loadInstalledPack,
  planUpdate,
  readLocalManifest,
  updateContent,
  type FileStore,
  type Manifest,
} from '../../../src/core/update';

const enc = new TextEncoder();
const dec = new TextDecoder();

function memStore(): FileStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async read(p) {
      return files.get(p) ?? null;
    },
    async write(p, d) {
      files.set(p, d);
    },
    async remove(p) {
      files.delete(p);
    },
    async rename(from, to) {
      const d = files.get(from);
      if (!d) throw new Error('missing ' + from);
      files.set(to, d);
      files.delete(from);
    },
  };
}

async function sha(b: Uint8Array): Promise<string> {
  const h = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', b));
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function build(
  version: string,
  contents: Record<string, string>,
  minAppVersion = '0.1.0',
): Promise<{ manifest: Manifest; bytes: Record<string, Uint8Array> }> {
  const bytes: Record<string, Uint8Array> = {};
  const files = [];
  for (const [path, text] of Object.entries(contents)) {
    const b = enc.encode(text);
    bytes[path] = b;
    files.push({ path, sha256: await sha(b), size: b.length });
  }
  return { manifest: { packId: 'adult', version, minAppVersion, files }, bytes };
}

const packJson = (n: string) => JSON.stringify({ meta: n });
const fetcher = (bytes: Record<string, Uint8Array>) => async (p: string) => {
  const b = bytes[p];
  if (!b) throw new Error('404 ' + p);
  return b;
};

describe('compareVersions', () => {
  it('orders numerically', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.1.0', '0.1.1')).toBe(-1);
  });
  it('throws on malformed input', () => {
    expect(() => compareVersions('1.0', '1.0.0')).toThrow();
    expect(() => compareVersions('a.b.c', '1.0.0')).toThrow();
  });
});

describe('planUpdate', () => {
  it('none when remote is not newer', async () => {
    const { manifest } = await build('1.0.0', { 'pack.json': packJson('a') });
    expect(planUpdate(manifest, manifest, '0.1.0')).toEqual({ action: 'none', files: [] });
  });
  it('needAppUpdate when app is too old', async () => {
    const { manifest } = await build('1.0.0', { 'pack.json': 'x' }, '0.2.0');
    expect(planUpdate(null, manifest, '0.1.0')).toEqual({ action: 'needAppUpdate', files: [] });
  });
  it('lists only changed or new files', async () => {
    const a = await build('1.0.0', { 'pack.json': 'one', 'img/a.png': 'A' });
    const b = await build('1.1.0', { 'pack.json': 'two', 'img/a.png': 'A', 'img/b.png': 'B' });
    const plan = planUpdate(a.manifest, b.manifest, '0.1.0');
    expect(plan.action).toBe('download');
    expect([...plan.files].sort()).toEqual(['img/b.png', 'pack.json']);
  });
  it('downloads everything when local is null or packId differs', async () => {
    const b = await build('1.0.0', { 'pack.json': 'x', 'a.bin': 'y' });
    expect(planUpdate(null, b.manifest, '0.1.0').files).toEqual(['pack.json', 'a.bin']);
    const other = { ...b.manifest, packId: 'other', version: '9.0.0' };
    expect(planUpdate(other, b.manifest, '0.1.0').files).toEqual(['pack.json', 'a.bin']);
  });
});

describe('applyUpdate', () => {
  it('installs files and manifest, leaves staging empty', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': packJson('a'), 'img/a.png': 'A' });
    const plan = planUpdate(null, r.manifest, '0.1.0');
    expect(await applyUpdate(plan, r.manifest, fetcher(r.bytes), store)).toBe('ok');
    expect(dec.decode((await store.read('packs/adult/img/a.png'))!)).toBe('A');
    expect(await readLocalManifest(store, 'adult')).toEqual(r.manifest);
    expect([...store.files.keys()].some((k) => k.startsWith('staging/'))).toBe(false);
  });

  it('no-op plans do not write', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': 'x' });
    expect(await applyUpdate({ action: 'none', files: [] }, r.manifest, fetcher(r.bytes), store)).toBe('ok');
    expect(store.files.size).toBe(0);
  });

  async function installedV1() {
    const store = memStore();
    const v1 = await build('1.0.0', { 'pack.json': packJson('v1'), 'img/a.png': 'A1' });
    await applyUpdate(planUpdate(null, v1.manifest, '0.1.0'), v1.manifest, fetcher(v1.bytes), store);
    return { store, v1 };
  }

  it('hash mismatch on 2nd file -> failed, installed untouched, staging empty', async () => {
    const { store, v1 } = await installedV1();
    const before = new Map(store.files);
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });
    const bad = { ...v2.bytes, 'img/a.png': enc.encode('XX') };
    const plan = planUpdate(v1.manifest, v2.manifest, '0.1.0');
    expect(await applyUpdate(plan, v2.manifest, fetcher(bad), store)).toBe('failed');
    expect(store.files).toEqual(before);
  });

  it('size mismatch -> failed', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': 'abc' });
    r.manifest.files[0]!.size = 99;
    const plan = planUpdate(null, r.manifest, '0.1.0');
    expect(await applyUpdate(plan, r.manifest, fetcher(r.bytes), store)).toBe('failed');
    expect(store.files.size).toBe(0);
  });

  it('fetch throwing midway -> failed, installed untouched, staging empty', async () => {
    const { store, v1 } = await installedV1();
    const before = new Map(store.files);
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });
    const partial = { 'pack.json': v2.bytes['pack.json']! };
    const plan = planUpdate(v1.manifest, v2.manifest, '0.1.0');
    expect(await applyUpdate(plan, v2.manifest, fetcher(partial), store)).toBe('failed');
    expect(store.files).toEqual(before);
  });
});

describe('updateContent', () => {
  const baseUrl = 'https://cdn.example/funch/';
  function server(r: { manifest: Manifest; bytes: Record<string, Uint8Array> }) {
    return async (url: string) => {
      const root = baseUrl.replace(/\/$/, '');
      if (url === `${root}/manifest.json`) return enc.encode(JSON.stringify(r.manifest));
      const path = url.slice(root.length + 1);
      const b = r.bytes[path];
      if (!b) throw new Error('404');
      return b;
    };
  }

  it('empty baseUrl -> disabled without network', async () => {
    let called = false;
    const res = await updateContent({
      baseUrl: '',
      appVersion: '0.1.0',
      store: memStore(),
      fetchBytes: async () => {
        called = true;
        return new Uint8Array();
      },
    });
    expect(res).toBe('disabled');
    expect(called).toBe(false);
  });

  it('manifest fetch throws or is invalid -> offline', async () => {
    const opts = { baseUrl, appVersion: '0.1.0', store: memStore() };
    expect(await updateContent({ ...opts, fetchBytes: async () => { throw new Error('net'); } })).toBe('offline');
    expect(await updateContent({ ...opts, fetchBytes: async () => enc.encode('{"nope":1}') })).toBe('offline');
    expect(await updateContent({ ...opts, fetchBytes: async () => enc.encode('not json') })).toBe('offline');
  });

  it('needAppUpdate when app too old', async () => {
    const r = await build('1.0.0', { 'pack.json': '{}' }, '5.0.0');
    const res = await updateContent({ baseUrl, appVersion: '0.1.0', store: memStore(), fetchBytes: server(r) });
    expect(res).toBe('needAppUpdate');
  });

  it('updated, then none; loadInstalledPack reflects it', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': JSON.stringify({ hello: 'pack' }), 'img/a.png': 'A' });
    const opts = { baseUrl, appVersion: '0.1.0', store, fetchBytes: server(r) };
    expect(await loadInstalledPack(store, 'adult')).toBeNull();
    expect(await updateContent(opts)).toBe('updated');
    expect(await loadInstalledPack(store, 'adult')).toEqual({ hello: 'pack' });
    expect(await updateContent(opts)).toBe('none');
  });

  it('failed download -> failed', async () => {
    const r = await build('1.0.0', { 'pack.json': '{}', 'a.bin': 'A' });
    delete r.bytes['a.bin'];
    const res = await updateContent({ baseUrl, appVersion: '0.1.0', store: memStore(), fetchBytes: server(r) });
    expect(res).toBe('failed');
  });
});
