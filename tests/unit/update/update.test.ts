import { describe, expect, it } from 'vitest';
import {
  applyUpdate,
  compareVersions,
  installedPath,
  loadInstalledPack,
  planUpdate,
  readLocalManifest,
  updateContent,
  type FileStore,
  type Manifest,
} from '../../../src/core/update';

const enc = new TextEncoder();
const dec = new TextDecoder();

function memStore(): FileStore & { files: Map<string, Uint8Array>; failWriteAt: number | null; writes: number } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    failWriteAt: null as number | null,
    writes: 0,
    async read(p) {
      return files.get(p) ?? null;
    },
    async write(p, d) {
      this.writes++;
      if (this.failWriteAt !== null && this.writes === this.failWriteAt) throw new Error('disk full');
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

describe('installedPath', () => {
  it('resolves under the versioned dir', async () => {
    const { manifest } = await build('1.2.3', { 'img/a.png': 'A' });
    expect(installedPath(manifest, 'img/a.png')).toBe('packs/adult/1.2.3/img/a.png');
  });
});

describe('applyUpdate', () => {
  async function installedV1() {
    const store = memStore();
    const v1 = await build('1.0.0', { 'pack.json': packJson('v1'), 'img/a.png': 'A1' });
    expect(await applyUpdate(planUpdate(null, v1.manifest, '0.1.0'), v1.manifest, fetcher(v1.bytes), store)).toBe('ok');
    return { store, v1 };
  }

  it('first install writes the versioned dir and the pointer', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': packJson('a'), 'img/a.png': 'A' });
    const plan = planUpdate(null, r.manifest, '0.1.0');
    expect(await applyUpdate(plan, r.manifest, fetcher(r.bytes), store)).toBe('ok');
    expect(dec.decode((await store.read('packs/adult/1.0.0/img/a.png'))!)).toBe('A');
    expect(await readLocalManifest(store, 'adult')).toEqual(r.manifest);
    expect([...store.files.keys()].sort()).toEqual([
      'packs/adult/1.0.0/img/a.png',
      'packs/adult/1.0.0/pack.json',
      'packs/adult/manifest.json',
    ]);
  });

  it('no-op plans do not write', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': 'x' });
    expect(await applyUpdate({ action: 'none', files: [] }, r.manifest, fetcher(r.bytes), store)).toBe('ok');
    expect(store.files.size).toBe(0);
  });

  it('update copies unchanged files into the new dir and removes the old version after commit', async () => {
    const { store, v1 } = await installedV1();
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A1' });
    const plan = planUpdate(v1.manifest, v2.manifest, '0.1.0');
    expect(plan.files).toEqual(['pack.json']);
    const fetched: string[] = [];
    const f = async (p: string) => {
      fetched.push(p);
      return v2.bytes[p]!;
    };
    expect(await applyUpdate(plan, v2.manifest, f, store)).toBe('ok');
    expect(fetched).toEqual(['pack.json']);
    expect([...store.files.keys()].sort()).toEqual([
      'packs/adult/1.1.0/img/a.png',
      'packs/adult/1.1.0/pack.json',
      'packs/adult/manifest.json',
    ]);
    expect(await readLocalManifest(store, 'adult')).toEqual(v2.manifest);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v2' });
  });

  it('unchanged file missing locally is fetched from the server', async () => {
    const { store, v1 } = await installedV1();
    store.files.delete('packs/adult/1.0.0/img/a.png');
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A1' });
    const plan = planUpdate(v1.manifest, v2.manifest, '0.1.0');
    expect(await applyUpdate(plan, v2.manifest, fetcher(v2.bytes), store)).toBe('ok');
    expect(dec.decode((await store.read('packs/adult/1.1.0/img/a.png'))!)).toBe('A1');
  });

  it('unchanged file corrupted locally is fetched from the server', async () => {
    const { store, v1 } = await installedV1();
    store.files.set('packs/adult/1.0.0/img/a.png', enc.encode('ZZ'));
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A1' });
    const plan = planUpdate(v1.manifest, v2.manifest, '0.1.0');
    expect(await applyUpdate(plan, v2.manifest, fetcher(v2.bytes), store)).toBe('ok');
    expect(dec.decode((await store.read('packs/adult/1.1.0/img/a.png'))!)).toBe('A1');
  });

  it('hash mismatch on 2nd file -> failed, installed untouched, nothing under new dir', async () => {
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

  it('fetch throwing midway -> failed, installed untouched', async () => {
    const { store, v1 } = await installedV1();
    const before = new Map(store.files);
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });
    const partial = { 'pack.json': v2.bytes['pack.json']! };
    const plan = planUpdate(v1.manifest, v2.manifest, '0.1.0');
    expect(await applyUpdate(plan, v2.manifest, fetcher(partial), store)).toBe('failed');
    expect(store.files).toEqual(before);
  });

  it.each([1, 2, 3])('write failing on call %i during update -> failed, pointer and old files unchanged', async (n) => {
    const { store, v1 } = await installedV1();
    const before = new Map(store.files);
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });
    const plan = planUpdate(v1.manifest, v2.manifest, '0.1.0');
    store.failWriteAt = store.writes + n; // call 3 is the pointer write itself
    expect(await applyUpdate(plan, v2.manifest, fetcher(v2.bytes), store)).toBe('failed');
    expect(store.files).toEqual(before);
    expect([...store.files.keys()].some((k) => k.includes('/1.1.0/'))).toBe(false);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
  });

  it('interrupted first install -> no pointer, no pack', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': packJson('a'), 'img/a.png': 'A' });
    store.failWriteAt = 2;
    expect(await applyUpdate(planUpdate(null, r.manifest, '0.1.0'), r.manifest, fetcher(r.bytes), store)).toBe('failed');
    expect(store.files.size).toBe(0);
    expect(await readLocalManifest(store, 'adult')).toBeNull();
    expect(await loadInstalledPack(store, 'adult')).toBeNull();
  });

  it('same version as installed -> failed without writes', async () => {
    const { store, v1 } = await installedV1();
    const writes = store.writes;
    const plan = { action: 'download' as const, files: ['pack.json'] };
    expect(await applyUpdate(plan, v1.manifest, fetcher(v1.bytes), store)).toBe('failed');
    expect(store.writes).toBe(writes);
  });

  it('invalid manifest -> failed without writes', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': 'x' });
    const bad = { ...r.manifest, files: [{ ...r.manifest.files[0]!, path: '../x' }] };
    expect(await applyUpdate({ action: 'download', files: ['../x'] }, bad, fetcher(r.bytes), store)).toBe('failed');
    expect(store.writes).toBe(0);
  });
});

describe('loadInstalledPack', () => {
  it('null when pack.json does not match the manifest hash', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': JSON.stringify({ a: 1 }) });
    await applyUpdate(planUpdate(null, r.manifest, '0.1.0'), r.manifest, fetcher(r.bytes), store);
    store.files.set('packs/adult/1.0.0/pack.json', enc.encode(JSON.stringify({ a: 2 })));
    expect(await loadInstalledPack(store, 'adult')).toBeNull();
  });

  it('null when pack.json is missing', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': '{}' });
    await applyUpdate(planUpdate(null, r.manifest, '0.1.0'), r.manifest, fetcher(r.bytes), store);
    store.files.delete('packs/adult/1.0.0/pack.json');
    expect(await loadInstalledPack(store, 'adult')).toBeNull();
  });
});

describe('manifest validation', () => {
  const baseUrl = 'https://cdn.example/funch';
  async function offlineFor(mutate: (m: Manifest) => void): Promise<string> {
    const r = await build('1.0.0', { 'pack.json': '{}', 'img/a.png': 'A' });
    mutate(r.manifest);
    const store = memStore();
    const res = await updateContent({
      baseUrl,
      appVersion: '0.1.0',
      store,
      fetchBytes: async (u) => {
        if (u.endsWith('/manifest.json')) return enc.encode(JSON.stringify(r.manifest));
        return r.bytes[u.slice(baseUrl.length + 1)] ?? new Uint8Array();
      },
    });
    expect(store.writes).toBe(0);
    return res;
  }
  it('rejects traversal path', async () => {
    expect(await offlineFor((m) => (m.files[1]!.path = '../x'))).toBe('offline');
    expect(await offlineFor((m) => (m.files[1]!.path = '/abs'))).toBe('offline');
    expect(await offlineFor((m) => (m.files[1]!.path = 'a\\b'))).toBe('offline');
    expect(await offlineFor((m) => (m.files[1]!.path = 'a//b'))).toBe('offline');
  });
  it('rejects manifest.json as a file path', async () => {
    expect(await offlineFor((m) => (m.files[1]!.path = 'manifest.json'))).toBe('offline');
  });
  it('rejects duplicate paths', async () => {
    expect(await offlineFor((m) => (m.files[1]!.path = 'pack.json'))).toBe('offline');
  });
  it('rejects uppercase sha256', async () => {
    expect(await offlineFor((m) => (m.files[1]!.sha256 = m.files[1]!.sha256.toUpperCase()))).toBe('offline');
  });
  it('rejects bad packId, negative or fractional size', async () => {
    expect(await offlineFor((m) => (m.packId = '../adult'))).toBe('offline');
    expect(await offlineFor((m) => (m.files[1]!.size = -1))).toBe('offline');
    expect(await offlineFor((m) => (m.files[1]!.size = 1.5))).toBe('offline');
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

  it('a server pack whose packId is not the one the game loads -> wrongPack, nothing installed or fetched', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': JSON.stringify({ hello: 'pack' }) });
    r.manifest = { ...r.manifest, packId: 'other' };
    const fetched: string[] = [];
    const fetchBytes = async (url: string) => {
      fetched.push(url);
      return server(r)(url);
    };
    const res = await updateContent({ baseUrl, appVersion: '0.1.0', store, fetchBytes, localPackId: 'adult' });
    expect(res).toBe('wrongPack');
    expect(fetched).toEqual(['https://cdn.example/funch/manifest.json']);
    expect(store.files.size).toBe(0);
    expect(await loadInstalledPack(store, 'other')).toBeNull();
  });

  it('skip sees the server release first; a skipped release -> skipped, nothing but the manifest fetched', async () => {
    const store = memStore();
    const r = await build('1.0.4', { 'pack.json': '{}', 'a.bin': 'A' });
    const fetched: string[] = [];
    const fetchBytes = async (url: string) => {
      fetched.push(url);
      return server(r)(url);
    };
    const asked: string[] = [];
    const res = await updateContent({ baseUrl, appVersion: '0.1.0', store, fetchBytes, skip: v => { asked.push(v); return true; } });
    expect(res).toBe('skipped');
    expect(asked).toEqual(['1.0.4']);
    expect(fetched).toEqual(['https://cdn.example/funch/manifest.json']);
    expect(store.files.size).toBe(0);
    expect(await updateContent({ baseUrl, appVersion: '0.1.0', store, fetchBytes: server(r), skip: () => false })).toBe('updated');
  });

  it('skip is not asked about a release that is already installed', async () => {
    const store = memStore();
    const r = await build('1.0.4', { 'pack.json': '{}' });
    expect(await updateContent({ baseUrl, appVersion: '0.1.0', store, fetchBytes: server(r) })).toBe('updated');
    const asked: string[] = [];
    expect(await updateContent({ baseUrl, appVersion: '0.1.0', store, fetchBytes: server(r), skip: v => { asked.push(v); return true; } })).toBe('none');
    expect(asked).toEqual([]);
  });

  it('failed download -> failed', async () => {
    const r = await build('1.0.0', { 'pack.json': '{}', 'a.bin': 'A' });
    delete r.bytes['a.bin'];
    const res = await updateContent({ baseUrl, appVersion: '0.1.0', store: memStore(), fetchBytes: server(r) });
    expect(res).toBe('failed');
  });

  // P-02: a pack whose files hash right but whose content is wrong replaced the good version,
  // and the next launch fell back to the base pack with the good version's files gone.
  it('a new version that fails the check -> invalid; the installed version and its files stay', async () => {
    const store = memStore();
    const v1 = await build('1.0.0', { 'pack.json': JSON.stringify({ good: 1 }), 'img/a.png': 'A' });
    expect(await updateContent({ baseUrl, appVersion: '0.1.0', store, fetchBytes: server(v1) })).toBe('updated');
    const before = [...store.files.keys()].sort();
    const v2 = await build('2.0.0', { 'pack.json': JSON.stringify({ broken: 1 }), 'img/a.png': 'A' });
    const seen: unknown[] = [];
    const check = (pack: unknown) => {
      seen.push(pack);
      return (pack as { broken?: number }).broken ? ['scenes.ch1_intro.script: unknown script \'absent\''] : [];
    };
    const opts = { baseUrl, appVersion: '0.1.0', store, fetchBytes: server(v2), check };
    expect(await updateContent(opts)).toBe('invalid');
    expect(seen).toEqual([{ broken: 1 }]);
    expect([...store.files.keys()].sort()).toEqual(before);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ good: 1 });
    expect(await updateContent(opts)).toBe('invalid'); // checked again next launch, never 'none'
  });

  it('with a check, a pack.json that is missing, not JSON, or makes the check throw -> invalid', async () => {
    const check = () => [];
    for (const contents of [{ 'a.bin': 'A' }, { 'pack.json': '{oops' }]) {
      const r = await build('1.0.0', contents);
      const store = memStore();
      expect(await updateContent({ baseUrl, appVersion: '0.1.0', store, fetchBytes: server(r), check })).toBe('invalid');
      expect(store.files.size).toBe(0);
    }
    const r = await build('1.0.0', { 'pack.json': '{}' });
    const throwing = () => { throw new Error('merge failed'); };
    expect(await updateContent({ baseUrl, appVersion: '0.1.0', store: memStore(), fetchBytes: server(r), check: throwing })).toBe('invalid');
  });

  it('a new version that passes the check is installed as before', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': JSON.stringify({ ok: 1 }) });
    expect(await updateContent({ baseUrl, appVersion: '0.1.0', store, fetchBytes: server(r), check: () => [] })).toBe('updated');
    expect(await loadInstalledPack(store, 'adult')).toEqual({ ok: 1 });
  });
});
