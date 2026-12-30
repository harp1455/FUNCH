// Vitest: the content store on the device (src/core/update.ts, spec 2026-12-26-first-run-and-content-download §3.4).
// A release is downloaded beside the installed one (stageUpdate: only the files whose content the
// device does not have, each kept once under files/<sha256>), and becomes the installed one at the
// next start (commitStaged: the one write of the pointer). The store here is in memory: it counts
// every read, write, remove and size call and can be told to fail at a given one.
import { describe, expect, it } from 'vitest';
import {
  blobPath,
  checkContent,
  commitStaged,
  compareVersions,
  fileAt,
  isManifest,
  loadInstalledPack,
  planUpdate,
  readLocalManifest,
  readStagedManifest,
  stageUpdate,
  type FileStore,
  type Manifest,
  type PackCheck,
} from '../../../src/core/update';

const enc = new TextEncoder();
const dec = new TextDecoder();

/** The stand-in server's address. */
const BASE = 'https://cdn.example/funch';
const POINTER = 'packs/adult/manifest.json';
const NEXT = 'packs/adult/next.json';
const PARTIAL = 'packs/adult/partial.json';

type Op = 'read' | 'write' | 'remove' | 'size';
type MemStore = FileStore & {
  /** What is stored, by path. */
  files: Map<string, Uint8Array>;
  /** Every call so far, in order. */
  calls: { op: Op; path: string }[];
  /** The paths of the `op` calls made after the first `from` calls (default: all of them). */
  paths(op: Op, from?: number): string[];
  /** The nth `op` call from now (1 = the next one) throws. */
  failAt(op: Op, n: number): void;
  /** Every `op` call from now on throws (the app was killed), until heal(). */
  failFrom(op: Op): void;
  /** No call throws any more. */
  heal(): void;
};

/** An in-memory FileStore that counts its calls and fails where it is told to. */
function memStore(): MemStore {
  const files = new Map<string, Uint8Array>();
  const calls: { op: Op; path: string }[] = [];
  const count = new Map<Op, number>();
  const failOn = new Map<Op, number>();
  const dead = new Set<Op>();
  const note = (op: Op, path: string): void => {
    calls.push({ op, path });
    const n = (count.get(op) ?? 0) + 1;
    count.set(op, n);
    if (dead.has(op) || failOn.get(op) === n) throw new Error(`${op} failed: ${path}`);
  };
  return {
    files,
    calls,
    paths: (op, from = 0) => calls.slice(from).filter((c) => c.op === op).map((c) => c.path),
    failAt(op, n) {
      failOn.set(op, (count.get(op) ?? 0) + n);
    },
    failFrom(op) {
      dead.add(op);
    },
    heal() {
      dead.clear();
      failOn.clear();
    },
    async read(p) {
      note('read', p);
      return files.get(p) ?? null;
    },
    async write(p, d) {
      note('write', p);
      files.set(p, d);
    },
    async remove(p) {
      note('remove', p);
      files.delete(p);
    },
    async rename(from, to) {
      const d = files.get(from);
      if (!d) throw new Error('missing ' + from);
      files.set(to, d);
      files.delete(from);
    },
    async size(p) {
      note('size', p);
      return files.get(p)?.length ?? null;
    },
  };
}

async function sha(b: Uint8Array): Promise<string> {
  const h = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', b as BufferSource));
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Where the device keeps a file with this text (packs/adult/files/<sha256>). */
const blob = async (text: string): Promise<string> => blobPath('adult', await sha(enc.encode(text)));

type Release = { manifest: Manifest; bytes: Record<string, Uint8Array> };

/** A release as the server lists it: every file's sha256 and size, in the order given. */
async function build(version: string, contents: Record<string, string>, minAppVersion = '0.1.0'): Promise<Release> {
  const bytes: Record<string, Uint8Array> = {};
  const files = [];
  for (const [path, text] of Object.entries(contents)) {
    const b = enc.encode(text);
    bytes[path] = b;
    files.push({ path, sha256: await sha(b), size: b.length });
  }
  return { manifest: { packId: 'adult', version, minAppVersion, files }, bytes };
}

const packJson = (n: string): string => JSON.stringify({ meta: n });

/** The stand-in server for `r`; every path asked for is pushed onto `fetched`. A file not in `r.bytes` is a 404. */
function server(r: Release, fetched: string[] = []): (url: string) => Promise<Uint8Array> {
  return async (url) => {
    const path = url.slice(BASE.length + 1);
    fetched.push(path);
    if (path === 'manifest.json') return enc.encode(JSON.stringify(r.manifest));
    const b = r.bytes[path];
    if (!b) throw new Error('404 ' + path);
    return b;
  };
}

type StageExtra = Partial<Pick<Parameters<typeof stageUpdate>[0], 'check' | 'onProgress' | 'cancelled' | 'parallel' | 'fetchBytes' | 'bigBytes'>>;

/** Downloads `r` beside the installed release. */
const stage = (store: FileStore, r: Release, fetched: string[] = [], extra: StageExtra = {}) =>
  stageUpdate({ baseUrl: BASE, remote: r.manifest, fetchBytes: server(r, fetched), store, ...extra });

const commit = (store: FileStore, check?: PackCheck) => commitStaged({ store, packId: 'adult', check });

/** Downloads `r` and makes it the installed release, as two launches would. */
async function install(store: FileStore, r: Release): Promise<void> {
  expect(await stage(store, r)).toBe('staged');
  expect(await commit(store)).toEqual({ kind: 'committed', version: r.manifest.version });
}

/** Puts `r` on the device the way builds before this store did: every file under packs/adult/<version>/, a pointer with no `at`. */
function installOld(store: MemStore, r: Release): void {
  for (const [path, b] of Object.entries(r.bytes)) store.files.set(`packs/adult/${r.manifest.version}/${path}`, b);
  store.files.set(POINTER, enc.encode(JSON.stringify(r.manifest)));
}

/** The files on the device that neither the installed nor the downloaded list points at (the three lists apart). */
async function orphans(store: MemStore): Promise<string[]> {
  const kept = new Set([POINTER, NEXT, PARTIAL]);
  for (const m of [await readLocalManifest(store, 'adult'), await readStagedManifest(store, 'adult')]) {
    for (const f of m?.files ?? []) kept.add(fileAt(m!, f));
  }
  return [...store.files.keys()].filter((p) => !kept.has(p)).sort();
}

const text = (store: MemStore, path: string): string | null => {
  const b = store.files.get(path);
  return b ? dec.decode(b) : null;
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

describe('blobPath and fileAt', () => {
  it('a file with no `at` is where older builds installed it, under the version folder', async () => {
    const { manifest } = await build('1.2.3', { 'img/a.png': 'A' });
    expect(fileAt(manifest, manifest.files[0]!)).toBe('packs/adult/1.2.3/img/a.png');
  });

  it('a file with `at` is where the list says', async () => {
    const { manifest } = await build('1.2.3', { 'img/a.png': 'A' });
    const entry = { ...manifest.files[0]!, at: 'packs/adult/1.0.0/img/a.png' };
    expect(fileAt(manifest, entry)).toBe('packs/adult/1.0.0/img/a.png');
  });

  it('a file\'s content is kept under files/, named by its sha256', async () => {
    const hash = await sha(enc.encode('A'));
    expect(blobPath('adult', hash)).toBe(`packs/adult/files/${hash}`);
  });
});

describe('isManifest and `at`', () => {
  const withAt = async (at: unknown): Promise<unknown> => {
    const { manifest } = await build('1.0.0', { 'pack.json': '{}', 'img/a.png': 'A' });
    return { ...manifest, files: [manifest.files[0], { ...manifest.files[1], at }] };
  };

  it('accepts a place under the pack\'s own folder', async () => {
    expect(isManifest(await withAt(await blob('A')))).toBe(true);
    expect(isManifest(await withAt('packs/adult/1.0.0/img/a.png'))).toBe(true);
  });

  it.each([
    ['another pack\'s folder', 'packs/other/files/abc'],
    ['outside packs/', 'saves/funch.save'],
    ['a climb out of the folder', 'packs/adult/../other/x'],
    ['an absolute path', '/packs/adult/files/abc'],
    ['a backslash', 'packs/adult\\files\\abc'],
    ['an empty step', 'packs/adult//abc'],
    ['the pack folder itself', 'packs/adult/'],
    ['the installed list', POINTER],
    ['the downloaded list', NEXT],
    ['the note of a download under way', PARTIAL],
    ['a number', 7],
    ['null', null],
  ])('rejects %s', async (_name, at) => {
    expect(isManifest(await withAt(at))).toBe(false);
  });
});

describe('stageUpdate', () => {
  async function installedV1() {
    const store = memStore();
    const v1 = await build('1.0.0', { 'pack.json': packJson('v1'), 'img/a.png': 'A1' });
    await install(store, v1);
    return { store, v1 };
  }

  it('a first download writes each file once under files/<sha256>, then the downloaded list; nothing is installed yet', async () => {
    // Arrange
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': packJson('a'), 'img/a.png': 'A' });

    // Act
    const result = await stage(store, r);

    // Assert
    expect(result).toBe('staged');
    expect(store.paths('write')).toEqual([PARTIAL, await blob(packJson('a')), await blob('A'), NEXT]);
    expect([...store.files.keys()].sort()).toEqual([await blob(packJson('a')), await blob('A'), NEXT].sort());
    expect(text(store, await blob('A'))).toBe('A');
    expect(await readLocalManifest(store, 'adult')).toBeNull();
    expect(await loadInstalledPack(store, 'adult')).toBeNull();
    const next = await readStagedManifest(store, 'adult');
    expect(next).toMatchObject({ packId: 'adult', version: '1.0.0', minAppVersion: '0.1.0' });
    expect(next!.files).toEqual([
      { ...r.manifest.files[0], at: await blob(packJson('a')) },
      { ...r.manifest.files[1], at: await blob('A') },
    ]);
  });

  it('commitStaged then makes the downloaded list the installed one, and the files are read through it', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': packJson('a'), 'img/a.png': 'A' });
    await stage(store, r);

    expect(await commit(store)).toEqual({ kind: 'committed', version: '1.0.0' });

    expect([...store.files.keys()].sort()).toEqual([await blob(packJson('a')), await blob('A'), POINTER].sort());
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'a' });
    expect((await readLocalManifest(store, 'adult'))!.files.every((f) => f.at !== undefined)).toBe(true);
  });

  it('an update writes only the changed files: the unchanged one is not read, fetched or written again', async () => {
    // Arrange
    const { store } = await installedV1();
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A1' });
    const from = store.calls.length, fetched: string[] = [];

    // Act
    expect(await stage(store, v2, fetched)).toBe('staged');

    // Assert
    expect(fetched).toEqual(['pack.json']);
    expect(store.paths('write', from)).toEqual([PARTIAL, await blob(packJson('v2')), NEXT]);
    expect(store.paths('read', from)).not.toContain(await blob('A1'));
    expect(store.paths('size', from)).toContain(await blob('A1')); // looked at by size only
    const next = await readStagedManifest(store, 'adult');
    expect(next!.files.find((f) => f.path === 'img/a.png')!.at).toBe(await blob('A1'));
  });

  it('after the switch the old pack.json is gone and the unchanged file is the same one as before', async () => {
    const { store } = await installedV1();
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A1' });
    const kept = store.files.get(await blob('A1'));
    await stage(store, v2);

    expect(await commit(store)).toEqual({ kind: 'committed', version: '1.1.0' });

    expect([...store.files.keys()].sort()).toEqual([await blob(packJson('v2')), await blob('A1'), POINTER].sort());
    expect(store.files.get(await blob('A1'))).toBe(kept);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v2' });
  });

  it('a new version with no changed file is downloaded without fetching or writing a file', async () => {
    const { store, v1 } = await installedV1();
    const v2: Release = { manifest: { ...v1.manifest, version: '1.1.0' }, bytes: v1.bytes };
    const from = store.calls.length, fetched: string[] = [];

    expect(await stage(store, v2, fetched)).toBe('staged');

    expect(fetched).toEqual([]);
    expect(store.paths('write', from)).toEqual([NEXT]);
    expect(store.files.has(PARTIAL)).toBe(false);
  });

  it('an unchanged file that is missing on the device is fetched again', async () => {
    const { store } = await installedV1();
    store.files.delete(await blob('A1'));
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A1' });
    const fetched: string[] = [];

    expect(await stage(store, v2, fetched)).toBe('staged');

    expect(fetched).toEqual(['pack.json', 'img/a.png']);
    expect(text(store, await blob('A1'))).toBe('A1');
  });

  it('an unchanged file whose size on the device is wrong is fetched again', async () => {
    const { store } = await installedV1();
    store.files.set(await blob('A1'), enc.encode('A')); // cut short
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A1' });
    const fetched: string[] = [];

    expect(await stage(store, v2, fetched)).toBe('staged');

    expect(fetched).toEqual(['pack.json', 'img/a.png']);
    expect(text(store, await blob('A1'))).toBe('A1');
  });

  // Spec §1: a damaged installed picture is not repaired inside a version. It is carried as it is
  // (never read here); reading it for the screen leaves it out (distribution.ts installedArt).
  it('an unchanged file with other bytes of the right size is carried as it is, by its size alone', async () => {
    const { store } = await installedV1();
    store.files.set(await blob('A1'), enc.encode('ZZ'));
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A1' });
    const from = store.calls.length, fetched: string[] = [];

    expect(await stage(store, v2, fetched)).toBe('staged');

    expect(fetched).toEqual(['pack.json']);
    expect(store.paths('read', from)).not.toContain(await blob('A1'));
    expect(text(store, await blob('A1'))).toBe('ZZ');
  });

  it('a fetched file that fails its hash -> failed; the installed release is untouched and what was verified stays', async () => {
    // Arrange
    const { store } = await installedV1();
    const pointer = store.files.get(POINTER);
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });
    const bad: Release = { manifest: v2.manifest, bytes: { ...v2.bytes, 'img/a.png': enc.encode('XX') } };

    // Act
    const result = await stage(store, bad);

    // Assert
    expect(result).toBe('failed');
    expect(store.files.get(POINTER)).toBe(pointer);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
    expect(text(store, await blob('A1'))).toBe('A1');
    expect(text(store, await blob(packJson('v2')))).toBe(packJson('v2')); // verified before the failure: kept
    expect(store.files.has(await blob('A2'))).toBe(false); // the bad bytes were never written
    expect(store.files.has(NEXT)).toBe(false);
  });

  it('a file whose size is not the listed one -> failed, nothing but the note of the download is written', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': 'abc' });
    r.manifest.files[0]!.size = 99;

    expect(await stage(store, r)).toBe('failed');

    expect([...store.files.keys()]).toEqual([PARTIAL]);
  });

  it('a fetch that throws midway -> failed; the installed release is untouched and the file before it stays', async () => {
    const { store } = await installedV1();
    const pointer = store.files.get(POINTER);
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });
    const partial: Release = { manifest: v2.manifest, bytes: { 'pack.json': v2.bytes['pack.json']! } };

    expect(await stage(store, partial)).toBe('failed');

    expect(store.files.get(POINTER)).toBe(pointer);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
    expect(store.files.has(await blob(packJson('v2')))).toBe(true);
    expect(store.files.has(NEXT)).toBe(false);
  });

  // The writes of a download, in order: the note (partial.json), pack.json, the picture, the downloaded list.
  it.each([1, 2, 3, 4])('a write failing on call %i of a download -> failed; the pointer and the installed files are unchanged', async (n) => {
    const { store } = await installedV1();
    const pointer = store.files.get(POINTER);
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });
    store.failAt('write', n);

    expect(await stage(store, v2)).toBe('failed');

    expect(store.files.get(POINTER)).toBe(pointer);
    expect(store.files.has(NEXT)).toBe(false);
    expect(text(store, await blob('A1'))).toBe('A1');
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
    expect(await commit(store)).toEqual({ kind: 'none' });
  });

  it('an interrupted first download keeps what it verified, and the next run fetches only the rest', async () => {
    // Arrange: the write of the second file fails (the note is write 1, pack.json write 2).
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': packJson('a'), 'img/a.png': 'A', 'img/b.png': 'B' });
    store.failAt('write', 3);
    expect(await stage(store, r)).toBe('failed');
    expect(await readLocalManifest(store, 'adult')).toBeNull();
    expect(await loadInstalledPack(store, 'adult')).toBeNull();
    expect(store.files.has(await blob(packJson('a')))).toBe(true);

    // Act
    const fetched: string[] = [], from = store.calls.length;
    const result = await stage(store, r, fetched);

    // Assert: pack.json is read back and hashed, not fetched or written again.
    expect(result).toBe('staged');
    expect(fetched).toEqual(['img/a.png', 'img/b.png']);
    expect(store.paths('read', from)).toContain(await blob(packJson('a')));
    expect(store.paths('write', from)).toEqual([PARTIAL, await blob('A'), await blob('B'), NEXT]);
    expect(await commit(store)).toEqual({ kind: 'committed', version: '1.0.0' });
    expect(await orphans(store)).toEqual([]);
  });

  it('a half-written file left by an interrupted run is fetched again, not trusted', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': packJson('a'), 'img/a.png': 'AAAA' });
    store.files.set(await blob('AAAA'), enc.encode('AA')); // cut short
    store.files.set(await blob(packJson('a')), enc.encode(packJson('b'))); // the right size, other bytes
    const fetched: string[] = [];

    expect(await stage(store, r, fetched)).toBe('staged');

    expect(fetched).toEqual(['pack.json', 'img/a.png']);
    expect(text(store, await blob('AAAA'))).toBe('AAAA');
    expect(text(store, await blob(packJson('a')))).toBe(packJson('a'));
  });

  it('a release that is not newer than the installed one -> failed without writes', async () => {
    const { store, v1 } = await installedV1();
    const from = store.calls.length;
    const older = await build('0.9.0', { 'pack.json': packJson('v0') });

    expect(await stage(store, v1)).toBe('failed');
    expect(await stage(store, older)).toBe('failed');

    expect(store.paths('write', from)).toEqual([]);
    expect(store.paths('remove', from)).toEqual([]);
  });

  it('an invalid manifest -> failed without writes', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': 'x' });
    const bad: Release = { manifest: { ...r.manifest, files: [{ ...r.manifest.files[0]!, path: '../x' }] }, bytes: r.bytes };

    expect(await stage(store, bad)).toBe('failed');

    expect(store.calls).toEqual([]);
  });

  it('a file the server cannot give -> failed', async () => {
    const r = await build('1.0.0', { 'pack.json': '{}', 'a.bin': 'A' });
    delete r.bytes['a.bin'];

    expect(await stage(memStore(), r)).toBe('failed');
  });

  it('`at` in the manifest it is given is ignored: the device decides where a file is kept', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': packJson('a'), 'img/a.png': 'A' });
    const sly: Release = {
      manifest: { ...r.manifest, files: r.manifest.files.map((f) => ({ ...f, at: 'packs/adult/1.0.0/planted' })) },
      bytes: r.bytes,
    };

    expect(await stage(store, sly)).toBe('staged');

    expect((await readStagedManifest(store, 'adult'))!.files.map((f) => f.at)).toEqual([await blob(packJson('a')), await blob('A')]);
    expect(store.files.has('packs/adult/1.0.0/planted')).toBe(false);
  });

  describe('pack.json first (P-02)', () => {
    const broken: PackCheck = (pack) => ((pack as { broken?: number }).broken ? ['scenes.ch1_intro.script: unknown script \'absent\''] : []);

    it('pack.json is fetched and checked before any picture: a pack the game cannot boot with -> invalid, no picture fetched, nothing kept', async () => {
      // Arrange: the server lists pictures first, as its sorted manifest does.
      const { store } = await installedV1();
      const v2 = await build('2.0.0', { 'art/aaa/a.png': 'A2', 'art/bbb/b.png': 'B2', 'pack.json': JSON.stringify({ broken: 1 }) });
      const fetched: string[] = [], from = store.calls.length, seen: unknown[] = [];

      // Act
      const result = await stage(store, v2, fetched, { check: (p) => { seen.push(p); return broken(p); } });

      // Assert
      expect(result).toBe('invalid');
      expect(fetched).toEqual(['pack.json']);
      expect(seen).toEqual([{ broken: 1 }]);
      expect(store.paths('write', from)).toEqual([PARTIAL]);
      expect(store.files.has(NEXT)).toBe(false);
      expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
      // Checked again at the next try, never taken for installed.
      expect(await stage(store, v2, fetched, { check: broken })).toBe('invalid');
    });

    it('with a check, a pack.json that is missing, not JSON, or makes the check throw -> invalid', async () => {
      const check: PackCheck = () => [];
      const releases: Record<string, string>[] = [{ 'a.bin': 'A' }, { 'pack.json': '{oops', 'a.bin': 'A' }];
      for (const contents of releases) {
        const r = await build('1.0.0', contents);
        const store = memStore(), fetched: string[] = [];
        expect(await stage(store, r, fetched, { check })).toBe('invalid');
        expect(fetched).not.toContain('a.bin');
        expect([...store.files.keys()].filter((p) => p !== PARTIAL)).toEqual([]);
      }
      const r = await build('1.0.0', { 'pack.json': '{}' });
      const throwing: PackCheck = () => { throw new Error('merge failed'); };
      expect(await stage(memStore(), r, [], { check: throwing })).toBe('invalid');
    });

    it('a pack.json that passes the check is downloaded, and installed at the switch', async () => {
      const store = memStore();
      const r = await build('1.0.0', { 'pack.json': JSON.stringify({ ok: 1 }) });

      expect(await stage(store, r, [], { check: () => [] })).toBe('staged');
      expect(await commit(store, () => [])).toEqual({ kind: 'committed', version: '1.0.0' });

      expect(await loadInstalledPack(store, 'adult')).toEqual({ ok: 1 });
    });

    it('an unchanged pack.json is still checked, from the copy on the device', async () => {
      const { store, v1 } = await installedV1();
      const v2 = await build('1.1.0', { 'pack.json': packJson('v1'), 'img/a.png': 'A2' });
      const fetched: string[] = [], seen: unknown[] = [];

      expect(await stage(store, v2, fetched, { check: (p) => { seen.push(p); return []; } })).toBe('staged');

      expect(seen).toEqual([{ meta: 'v1' }]);
      expect(fetched).toEqual(['img/a.png']);
      expect(v1.manifest.files[0]!.sha256).toBe(v2.manifest.files[0]!.sha256);
    });
  });

  describe('an install from a build before this store (packs/<packId>/<version>/…)', () => {
    async function oldV1() {
      const store = memStore();
      const v1 = await build('1.0.0', { 'art/aaa/a.png': 'A1', 'art/bbb/b.png': 'B1', 'pack.json': packJson('v1') });
      installOld(store, v1);
      return { store, v1 };
    }

    it('is read where it lies', async () => {
      const { store } = await oldV1();

      expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
      expect(store.paths('read')).toEqual([POINTER, 'packs/adult/1.0.0/pack.json']);
    });

    it('is carried into the next version without a copy: unchanged files stay in the old place, only the changed ones are written', async () => {
      // Arrange
      const { store } = await oldV1();
      const kept = store.files.get('packs/adult/1.0.0/art/bbb/b.png');
      const v2 = await build('1.0.1', { 'art/ccc/a.png': 'A2', 'art/bbb/b.png': 'B1', 'pack.json': packJson('v2') });
      const fetched: string[] = [];

      // Act
      expect(await stage(store, v2, fetched)).toBe('staged');
      expect(await commit(store)).toEqual({ kind: 'committed', version: '1.0.1' });

      // Assert: b.png was never read, written or moved; the pointer names its old place.
      expect(fetched).toEqual(['pack.json', 'art/ccc/a.png']);
      expect(store.paths('write')).toEqual([PARTIAL, await blob(packJson('v2')), await blob('A2'), NEXT, PARTIAL, POINTER]);
      expect(store.paths('read')).not.toContain('packs/adult/1.0.0/art/bbb/b.png');
      expect(store.files.get('packs/adult/1.0.0/art/bbb/b.png')).toBe(kept);
      const now = (await readLocalManifest(store, 'adult'))!;
      expect(now.files.map((f) => [f.path, f.at])).toEqual([
        ['art/ccc/a.png', await blob('A2')],
        ['art/bbb/b.png', 'packs/adult/1.0.0/art/bbb/b.png'],
        ['pack.json', await blob(packJson('v2'))],
      ]);
      // The old files no list points at any more are gone; nothing else is left over.
      expect([...store.files.keys()].sort()).toEqual([
        await blob(packJson('v2')), await blob('A2'), 'packs/adult/1.0.0/art/bbb/b.png', POINTER,
      ].sort());
      expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v2' });
    });

    it('a file kept in the old place goes when a later version drops it', async () => {
      const { store } = await oldV1();
      const v2 = await build('1.0.1', { 'art/aaa/a.png': 'A1', 'art/bbb/b.png': 'B1', 'pack.json': packJson('v2') });
      await install(store, v2);
      expect(store.files.has('packs/adult/1.0.0/art/bbb/b.png')).toBe(true);
      const v3 = await build('1.0.2', { 'art/aaa/a.png': 'A1', 'pack.json': packJson('v3') });

      await install(store, v3);

      expect([...store.files.keys()].sort()).toEqual([await blob(packJson('v3')), 'packs/adult/1.0.0/art/aaa/a.png', POINTER].sort());
    });
  });

  describe('progress, stopping and several at once', () => {
    const pictures = { 'art/a/a.png': 'AAAA', 'art/b/b.png': 'BBBBBB', 'art/c/c.png': 'CC', 'pack.json': packJson('p') };

    it('reports the bytes done after each finished file, up to the total that was to be fetched', async () => {
      // Arrange: a.png is on the device already; the other three are to be fetched.
      const store = memStore();
      await install(store, await build('1.0.0', { 'art/a/a.png': 'AAAA', 'pack.json': packJson('old') }));
      const v2 = await build('1.1.0', pictures);
      const found = await checkContent({ baseUrl: BASE, appVersion: '0.1.0', fetchBytes: server(v2), store, localPackId: 'adult' });
      const seen: [number, number][] = [];

      // Act
      expect(await stage(store, v2, [], { onProgress: (done, total) => seen.push([done, total]) })).toBe('staged');

      // Assert
      const total = packJson('p').length + 6 + 2;
      expect(found).toMatchObject({ kind: 'update', bytes: total, count: 3 });
      expect(seen).toEqual([[packJson('p').length, total], [packJson('p').length + 6, total], [total, total]]);
    });

    it('a file found from an interrupted run counts as done too, so the bar still reaches the end', async () => {
      const store = memStore();
      const r = await build('1.0.0', pictures);
      store.failAt('write', 4); // the note, pack.json, a.png, then b.png fails
      expect(await stage(store, r)).toBe('failed');
      const seen: [number, number][] = [];

      expect(await stage(store, r, [], { onProgress: (done, total) => seen.push([done, total]) })).toBe('staged');

      const total = Object.values(pictures).reduce((n, t) => n + t.length, 0);
      expect(seen.at(-1)).toEqual([total, total]);
      expect(seen).toHaveLength(4);
    });

    it('`cancelled` stops before the next file: cancelled, what was fetched stays and a later run fetches only the rest', async () => {
      // Arrange
      const store = memStore();
      const r = await build('1.0.0', pictures);
      const fetched: string[] = [];

      // Act: stop once two files are in.
      const result = await stage(store, r, fetched, { cancelled: () => fetched.length >= 2 });

      // Assert
      expect(result).toBe('cancelled');
      expect(fetched).toEqual(['pack.json', 'art/a/a.png']);
      expect(store.files.has(NEXT)).toBe(false);
      expect(store.files.has(await blob('AAAA'))).toBe(true);
      const again: string[] = [];
      expect(await stage(store, r, again)).toBe('staged');
      expect(again).toEqual(['art/b/b.png', 'art/c/c.png']);
    });

    it('`cancelled` before the first file fetches nothing', async () => {
      const store = memStore();
      const fetched: string[] = [];

      expect(await stage(store, await build('1.0.0', pictures), fetched, { cancelled: () => true })).toBe('cancelled');

      expect(fetched).toEqual([]);
    });

    it('fetches `parallel` files at a time after pack.json, and still every file once', async () => {
      // Arrange: a server that answers a file only after the others asked for had their turn.
      const store = memStore();
      const many = Object.fromEntries([['pack.json', packJson('p')], ...Array.from({ length: 7 }, (_, i) => [`art/${i}/p${i}.png`, `picture ${i}`])]);
      const r = await build('1.0.0', many);
      const fetched: string[] = [], give = server(r, fetched);
      let open = 0, peak = 0, alone = true;
      const slow = async (url: string): Promise<Uint8Array> => {
        open += 1;
        peak = Math.max(peak, open);
        if (url.endsWith('/pack.json') && open !== 1) alone = false;
        await new Promise((done) => { setTimeout(done, 1); });
        open -= 1;
        return give(url);
      };

      // Act
      const result = await stage(store, r, [], { fetchBytes: slow, parallel: 3 });

      // Assert
      expect(result).toBe('staged');
      expect(peak).toBe(3);
      expect(alone).toBe(true);
      expect(fetched[0]).toBe('pack.json');
      expect([...fetched].sort()).toEqual(Object.keys(many).sort());
      expect(await commit(store)).toEqual({ kind: 'committed', version: '1.0.0' });
      expect(await orphans(store)).toEqual([]);
    });

    it('fetches a file bigger than `bigBytes` alone, after the small ones, however many go at a time', async () => {
      // Arrange: three big sound files among small pictures.
      const store = memStore();
      const many = Object.fromEntries([
        ['pack.json', packJson('p')],
        ...Array.from({ length: 4 }, (_, i) => [`art/${i}/p${i}.png`, `picture ${i}`]),
        ...Array.from({ length: 3 }, (_, i) => [`sound/${i}/s${i}.mp3`, `a long piece of music number ${i}`]),
      ]);
      const r = await build('1.0.0', many);
      const fetched: string[] = [], give = server(r, fetched);
      let open = 0, bigPeak = 0, peak = 0;
      const slow = async (url: string): Promise<Uint8Array> => {
        open += 1;
        peak = Math.max(peak, open);
        if (url.includes('/sound/')) bigPeak = Math.max(bigPeak, open);
        await new Promise((done) => { setTimeout(done, 1); });
        open -= 1;
        return give(url);
      };

      // Act
      const result = await stage(store, r, [], { fetchBytes: slow, parallel: 3, bigBytes: 20 });

      // Assert
      expect(result).toBe('staged');
      expect(peak).toBe(3);
      expect(bigPeak).toBe(1);
      expect(fetched.slice(-3).every((p) => p.startsWith('sound/'))).toBe(true);
      expect([...fetched].sort()).toEqual(Object.keys(many).sort());
    });

    it('with several at once, a failure waits for the fetches under way and starts no new one', async () => {
      // Arrange: the second picture is a 404; the first is answered only a moment after the second was asked for.
      const store = memStore();
      const many = Object.fromEntries([['pack.json', packJson('p')], ...Array.from({ length: 6 }, (_, i) => [`art/${i}/p${i}.png`, `picture ${i}`])]);
      const r = await build('1.0.0', many);
      delete r.bytes['art/1/p1.png'];
      const fetched: string[] = [], give = server(r, fetched);
      let open = 0, release = (): void => undefined;
      const asked = new Promise<void>((done) => { release = done; });
      const held = async (url: string): Promise<Uint8Array> => {
        open += 1;
        try {
          if (url.endsWith('p0.png')) await asked;
          if (url.endsWith('p1.png')) setTimeout(release, 5);
          return await give(url);
        } finally {
          open -= 1;
        }
      };

      // Act
      const result = await stage(store, r, [], { fetchBytes: held, parallel: 2 });

      // Assert
      expect(result).toBe('failed');
      expect(open).toBe(0);
      expect(fetched).toEqual(['pack.json', 'art/1/p1.png', 'art/0/p0.png']);
      expect(store.files.has(await blob('picture 0'))).toBe(true); // it was under way: finished, verified and kept
    });
  });

  describe('what no list points at is removed', () => {
    it('two versions downloaded one after the other leave no file only the first one had', async () => {
      // Arrange: v2 is downloaded and waits; v3 is published before the game restarts.
      const { store } = await installedV1();
      const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2', 'img/b.png': 'B2' });
      const v3 = await build('1.2.0', { 'pack.json': packJson('v3'), 'img/a.png': 'A1', 'img/b.png': 'B2' });
      expect(await stage(store, v2)).toBe('staged');
      const fetched: string[] = [];

      // Act
      expect(await stage(store, v3, fetched)).toBe('staged');

      // Assert: b.png is taken over from the first download; v2's pack.json and a.png are gone.
      expect(fetched).toEqual(['pack.json']);
      expect(await orphans(store)).toEqual([]);
      expect([...store.files.keys()].sort()).toEqual([
        await blob(packJson('v1')), await blob('A1'), POINTER, // installed, still in use by the running game
        await blob(packJson('v3')), await blob('B2'), NEXT,
      ].sort());
      expect(await commit(store)).toEqual({ kind: 'committed', version: '1.2.0' });
      expect([...store.files.keys()].sort()).toEqual([await blob(packJson('v3')), await blob('A1'), await blob('B2'), POINTER].sort());
    });

    it('an earlier download stays ready while a newer one fails, and is installed at the next start', async () => {
      const { store } = await installedV1();
      const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });
      const v3 = await build('1.2.0', { 'pack.json': packJson('v3'), 'img/a.png': 'A3' });
      expect(await stage(store, v2)).toBe('staged');
      delete v3.bytes['img/a.png'];

      expect(await stage(store, v3)).toBe('failed');

      expect((await readStagedManifest(store, 'adult'))!.version).toBe('1.1.0');
      expect(await commit(store)).toEqual({ kind: 'committed', version: '1.1.0' });
      expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v2' });
    });

    it('the files of a download that was given up are removed when another version is downloaded', async () => {
      // Arrange: v2 stops after its pack.json and one picture; the server moves on to v3.
      const { store } = await installedV1();
      const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2', 'img/b.png': 'B2' });
      const fetched: string[] = [];
      expect(await stage(store, v2, fetched, { cancelled: () => fetched.length >= 2 })).toBe('cancelled');
      expect(await orphans(store)).toEqual([await blob(packJson('v2')), await blob('A2')].sort());
      const v3 = await build('1.2.0', { 'pack.json': packJson('v3'), 'img/a.png': 'A2', 'img/b.png': 'B3' });
      const again: string[] = [];

      // Act
      expect(await stage(store, v3, again)).toBe('staged');

      // Assert: v2's a.png is taken over (read back and hashed), its pack.json is removed.
      expect(again).toEqual(['pack.json', 'img/b.png']);
      expect(store.files.has(await blob(packJson('v2')))).toBe(false);
      expect(await orphans(store)).toEqual([]);
      expect(store.files.has(PARTIAL)).toBe(false);
    });

    it('a downloaded list lost in a failed write leaves no file unnamed: the next download still cleans up', async () => {
      // Arrange: v2 waits; v3 takes over v2's b.png, but writing its list fails and ruins the old one.
      const { store } = await installedV1();
      expect(await stage(store, await build('1.1.0', { 'pack.json': packJson('v2'), 'img/b.png': 'B2' }))).toBe('staged');
      store.failAt('write', 3); // the note, v3's pack.json, then the downloaded list
      expect(await stage(store, await build('1.2.0', { 'pack.json': packJson('v3'), 'img/b.png': 'B2' }))).toBe('failed');
      store.files.set(NEXT, enc.encode('{"packId":"adult","vers')); // cut short by the failed write
      expect(await readStagedManifest(store, 'adult')).toBeNull();

      // Act: the server moves on to a version without b.png.
      expect(await stage(store, await build('1.3.0', { 'pack.json': packJson('v4'), 'img/a.png': 'A1' }))).toBe('staged');

      // Assert
      expect(await orphans(store)).toEqual([]);
      expect(store.files.has(await blob('B2'))).toBe(false);
      expect([...store.files.keys()].sort()).toEqual([await blob(packJson('v1')), await blob('A1'), POINTER, await blob(packJson('v4')), NEXT].sort());
    });

    it('never removes a file the installed release uses, whatever the note of an old download says', async () => {
      const { store } = await installedV1();
      store.files.set(PARTIAL, enc.encode(JSON.stringify({ version: '0.9.0', files: [await blob('A1'), await blob(packJson('v1'))] })));
      const v2 = await build('1.1.0', { 'pack.json': packJson('v2') });

      expect(await stage(store, v2)).toBe('staged');

      expect(text(store, await blob('A1'))).toBe('A1');
      expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
    });

    it('ignores a note that names anything outside the pack\'s folder, or one of the lists', async () => {
      for (const path of ['saves/funch.save', 'packs/other/files/x', 'packs/adult/../x', POINTER, NEXT]) {
        const { store } = await installedV1();
        store.files.set('saves/funch.save', enc.encode('save'));
        store.files.set(PARTIAL, enc.encode(JSON.stringify({ version: '0.9.0', files: [path] })));
        const from = store.calls.length;

        expect(await stage(store, await build('1.1.0', { 'pack.json': packJson('v2') }))).toBe('staged');

        expect(store.paths('remove', from)).toEqual([PARTIAL]);
        expect(store.files.has('saves/funch.save')).toBe(true);
        expect(store.files.has(POINTER)).toBe(true);
      }
    });
  });
});

describe('commitStaged', () => {
  async function v1AndStagedV2(check?: PackCheck) {
    const store = memStore();
    const v1 = await build('1.0.0', { 'pack.json': packJson('v1'), 'img/a.png': 'A1' });
    await install(store, v1);
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });
    expect(await stage(store, v2, [], { check })).toBe('staged');
    return { store, v1, v2 };
  }

  it('nothing downloaded -> none, with no write', async () => {
    const store = memStore();

    expect(await commit(store)).toEqual({ kind: 'none' });

    expect(store.paths('write')).toEqual([]);
    expect(store.paths('remove')).toEqual([]);
  });

  it('the pointer changes only here: a download leaves it as it was, the switch writes it once', async () => {
    // Arrange
    const store = memStore();
    const v1 = await build('1.0.0', { 'pack.json': packJson('v1'), 'img/a.png': 'A1' });
    await install(store, v1);
    const pointer = store.files.get(POINTER), from = store.calls.length;
    const v2 = await build('1.1.0', { 'pack.json': packJson('v2'), 'img/a.png': 'A2' });

    // Act + Assert: the download
    expect(await stage(store, v2)).toBe('staged');
    expect(store.paths('write', from)).not.toContain(POINTER);
    expect(store.paths('remove', from)).not.toContain(POINTER);
    expect(store.files.get(POINTER)).toBe(pointer);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
    expect(text(store, await blob('A1'))).toBe('A1'); // the running game still reads its own files

    // Act + Assert: the switch
    const before = store.calls.length;
    expect(await commit(store)).toEqual({ kind: 'committed', version: '1.1.0' });
    expect(store.paths('write', before).filter((p) => p === POINTER)).toEqual([POINTER]);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v2' });
    expect(await orphans(store)).toEqual([]);
    expect([...store.files.keys()].sort()).toEqual([await blob(packJson('v2')), await blob('A2'), POINTER].sort());
  });

  it('a second call finds nothing more to do', async () => {
    const { store } = await v1AndStagedV2();
    await commit(store);
    const from = store.calls.length;

    expect(await commit(store)).toEqual({ kind: 'none' });

    expect(store.paths('write', from)).toEqual([]);
  });

  // P-02: the base pack may have changed with a new APK since the download.
  it('checks pack.json again and drops a download the game could not boot with: the installed release stays', async () => {
    // Arrange: the check passed at download time.
    const { store } = await v1AndStagedV2(() => []);
    const pointer = store.files.get(POINTER), seen: unknown[] = [];

    // Act
    const result = await commit(store, (pack) => { seen.push(pack); return ['characters.taeho: unknown skill']; });

    // Assert
    expect(result).toEqual({ kind: 'dropped', version: '1.1.0', why: 'invalid' });
    expect(seen).toEqual([{ meta: 'v2' }]);
    expect(store.files.get(POINTER)).toBe(pointer);
    expect(store.files.has(NEXT)).toBe(false);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
    expect(text(store, await blob('A1'))).toBe('A1');
    expect(await commit(store, () => [])).toEqual({ kind: 'none' });
  });

  it('a check that throws, or a downloaded pack.json that is not JSON, drops the download too', async () => {
    const a = await v1AndStagedV2();
    expect(await commit(a.store, () => { throw new Error('merge failed'); })).toEqual({ kind: 'dropped', version: '1.1.0', why: 'invalid' });
    expect(await loadInstalledPack(a.store, 'adult')).toEqual({ meta: 'v1' });

    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': '{oops' });
    expect(await stage(store, r)).toBe('staged'); // no check at download time
    expect(await commit(store, () => [])).toEqual({ kind: 'dropped', version: '1.0.0', why: 'invalid' });
    expect(await readLocalManifest(store, 'adult')).toBeNull();
  });

  it('the files of a dropped download are removed by the next download of another version, or taken over by it', async () => {
    const { store } = await v1AndStagedV2();
    expect(await commit(store, () => ['bad'])).toMatchObject({ kind: 'dropped' });
    expect(await orphans(store)).toEqual([await blob(packJson('v2')), await blob('A2')].sort());
    const v3 = await build('1.2.0', { 'pack.json': packJson('v3'), 'img/a.png': 'A2' });
    const fetched: string[] = [];

    expect(await stage(store, v3, fetched)).toBe('staged');

    expect(fetched).toEqual(['pack.json']);
    expect(await orphans(store)).toEqual([]);
  });

  it('a downloaded file that is gone or cut short -> dropped, the installed release stays', async () => {
    for (const damage of [(s: MemStore, p: string) => { s.files.delete(p); }, (s: MemStore, p: string) => { s.files.set(p, enc.encode('A')); }]) {
      const { store } = await v1AndStagedV2();
      const pointer = store.files.get(POINTER);
      damage(store, await blob('A2'));

      expect(await commit(store)).toEqual({ kind: 'dropped', version: '1.1.0', why: 'incomplete' });

      expect(store.files.get(POINTER)).toBe(pointer);
      expect(store.files.has(NEXT)).toBe(false);
      expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
    }
  });

  it('a downloaded pack.json whose bytes changed -> dropped, even with no check', async () => {
    const { store } = await v1AndStagedV2();
    store.files.set(await blob(packJson('v2')), enc.encode(packJson('v9')));

    expect(await commit(store)).toEqual({ kind: 'dropped', version: '1.1.0', why: 'incomplete' });

    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
  });

  it('a download that is not newer than the installed release is dropped', async () => {
    const { store } = await v1AndStagedV2();
    const next = store.files.get(NEXT)!;
    await commit(store);
    store.files.set(NEXT, next); // the same version again
    const from = store.calls.length;

    expect(await commit(store)).toEqual({ kind: 'dropped', version: '1.1.0', why: 'old' });

    expect(store.paths('write', from)).not.toContain(POINTER);
    expect(store.files.has(NEXT)).toBe(false);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v2' });
    expect(await orphans(store)).toEqual([]);
  });

  it('the pointer write failing -> failed: the installed release stays and the download is tried again at the next start', async () => {
    const { store } = await v1AndStagedV2();
    const pointer = store.files.get(POINTER);
    store.failAt('write', 2); // write 1 is the note of the old files, write 2 the pointer

    expect(await commit(store)).toEqual({ kind: 'failed', version: '1.1.0' });

    expect(store.files.get(POINTER)).toBe(pointer);
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v1' });
    expect(text(store, await blob('A1'))).toBe('A1');
    expect(await commit(store)).toEqual({ kind: 'committed', version: '1.1.0' });
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v2' });
    expect(await orphans(store)).toEqual([]);
  });

  it('removing the old files failing does not undo the switch', async () => {
    const { store } = await v1AndStagedV2();
    store.failFrom('remove');

    expect(await commit(store)).toEqual({ kind: 'committed', version: '1.1.0' });

    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v2' });
  });

  it('killed right after the switch: the old files are still named, and the next download removes them', async () => {
    // Arrange: every remove after the pointer write is lost.
    const { store } = await v1AndStagedV2();
    store.failFrom('remove');
    expect(await commit(store)).toEqual({ kind: 'committed', version: '1.1.0' });
    store.heal();
    expect(await orphans(store)).toEqual([await blob(packJson('v1')), await blob('A1')].sort());

    // Act: the next start, then the next release.
    expect(await commit(store)).toEqual({ kind: 'dropped', version: '1.1.0', why: 'old' });
    expect(await loadInstalledPack(store, 'adult')).toEqual({ meta: 'v2' });
    await install(store, await build('1.2.0', { 'pack.json': packJson('v3'), 'img/a.png': 'A2' }));

    // Assert
    expect(await orphans(store)).toEqual([]);
    expect([...store.files.keys()].sort()).toEqual([await blob(packJson('v3')), await blob('A2'), POINTER].sort());
  });

  it('a downloaded list that cannot be read is no download', async () => {
    const store = memStore();
    store.files.set(NEXT, enc.encode('{oops'));

    expect(await commit(store)).toEqual({ kind: 'none' });
    expect(await readLocalManifest(store, 'adult')).toBeNull();
  });
});

describe('loadInstalledPack', () => {
  it('null when pack.json does not match the manifest hash', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': JSON.stringify({ a: 1 }) });
    await install(store, r);
    store.files.set(await blob(JSON.stringify({ a: 1 })), enc.encode(JSON.stringify({ a: 2 })));
    expect(await loadInstalledPack(store, 'adult')).toBeNull();
  });

  it('null when pack.json is missing', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': '{}' });
    await install(store, r);
    store.files.delete(await blob('{}'));
    expect(await loadInstalledPack(store, 'adult')).toBeNull();
  });

  it('null when the pointer is for another pack, or not a manifest', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': '{}' });
    installOld(store, r);
    expect(await loadInstalledPack(store, 'other')).toBeNull();
    store.files.set(POINTER, enc.encode('{"nope":1}'));
    expect(await loadInstalledPack(store, 'adult')).toBeNull();
  });
});

describe('manifest validation', () => {
  async function checkFor(mutate: (m: Manifest) => void): Promise<string> {
    const r = await build('1.0.0', { 'pack.json': '{}', 'img/a.png': 'A' });
    mutate(r.manifest);
    const store = memStore();
    const res = await checkContent({ baseUrl: BASE, appVersion: '0.1.0', store, fetchBytes: server(r) });
    expect(store.paths('write')).toEqual([]);
    return res.kind;
  }
  it('rejects traversal path', async () => {
    expect(await checkFor((m) => (m.files[1]!.path = '../x'))).toBe('offline');
    expect(await checkFor((m) => (m.files[1]!.path = '/abs'))).toBe('offline');
    expect(await checkFor((m) => (m.files[1]!.path = 'a\\b'))).toBe('offline');
    expect(await checkFor((m) => (m.files[1]!.path = 'a//b'))).toBe('offline');
  });
  it('rejects manifest.json as a file path', async () => {
    expect(await checkFor((m) => (m.files[1]!.path = 'manifest.json'))).toBe('offline');
  });
  it('rejects duplicate paths', async () => {
    expect(await checkFor((m) => (m.files[1]!.path = 'pack.json'))).toBe('offline');
  });
  it('rejects uppercase sha256', async () => {
    expect(await checkFor((m) => (m.files[1]!.sha256 = m.files[1]!.sha256.toUpperCase()))).toBe('offline');
  });
  it('rejects bad packId, negative or fractional size', async () => {
    expect(await checkFor((m) => (m.packId = '../adult'))).toBe('offline');
    expect(await checkFor((m) => (m.files[1]!.size = -1))).toBe('offline');
    expect(await checkFor((m) => (m.files[1]!.size = 1.5))).toBe('offline');
  });
  it('rejects a place on the device outside the pack\'s folder', async () => {
    expect(await checkFor((m) => (m.files[1]!.at = 'saves/funch.save'))).toBe('offline');
  });
  it('accepts the manifest as built', async () => {
    expect(await checkFor(() => undefined)).toBe('update');
  });
});

describe('checkContent', () => {
  const opts = (store: FileStore, r: Release, fetched: string[] = []) =>
    ({ baseUrl: `${BASE}/`, appVersion: '0.1.0', store, fetchBytes: server(r, fetched) });

  it('empty baseUrl -> disabled without network', async () => {
    let called = false;
    const res = await checkContent({
      baseUrl: '',
      appVersion: '0.1.0',
      store: memStore(),
      fetchBytes: async () => {
        called = true;
        return new Uint8Array();
      },
    });
    expect(res).toEqual({ kind: 'disabled' });
    expect(called).toBe(false);
  });

  it('manifest fetch throws or is invalid -> offline', async () => {
    const o = { baseUrl: BASE, appVersion: '0.1.0', store: memStore() };
    expect(await checkContent({ ...o, fetchBytes: async () => { throw new Error('net'); } })).toEqual({ kind: 'offline' });
    expect(await checkContent({ ...o, fetchBytes: async () => enc.encode('{"nope":1}') })).toEqual({ kind: 'offline' });
    expect(await checkContent({ ...o, fetchBytes: async () => enc.encode('not json') })).toEqual({ kind: 'offline' });
  });

  it('needAppUpdate when app too old', async () => {
    const r = await build('1.0.0', { 'pack.json': '{}' }, '5.0.0');
    expect(await checkContent(opts(memStore(), r))).toEqual({ kind: 'needAppUpdate' });
  });

  it('update, then staged once it is downloaded, then none once it is installed', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': JSON.stringify({ hello: 'pack' }), 'img/a.png': 'A' });
    expect(await loadInstalledPack(store, 'adult')).toBeNull();

    const found = await checkContent(opts(store, r));
    expect(found).toEqual({ kind: 'update', remote: r.manifest, bytes: JSON.stringify({ hello: 'pack' }).length + 1, count: 2 });

    expect(await stage(store, r)).toBe('staged');
    expect(await checkContent(opts(store, r))).toEqual({ kind: 'staged', version: '1.0.0' });
    expect(await loadInstalledPack(store, 'adult')).toBeNull();

    await commit(store);
    expect(await checkContent(opts(store, r))).toEqual({ kind: 'none' });
    expect(await loadInstalledPack(store, 'adult')).toEqual({ hello: 'pack' });
  });

  it('a server pack whose packId is not the one the game loads -> wrongPack, nothing installed or fetched', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': JSON.stringify({ hello: 'pack' }) });
    r.manifest = { ...r.manifest, packId: 'other' };
    const fetched: string[] = [];
    const res = await checkContent({ ...opts(store, r, fetched), localPackId: 'adult' });
    expect(res).toEqual({ kind: 'wrongPack' });
    expect(fetched).toEqual(['manifest.json']);
    expect(store.files.size).toBe(0);
    expect(await loadInstalledPack(store, 'other')).toBeNull();
  });

  // What `skip` was for: the caller sees the release before anything is downloaded and may leave it.
  it('fetches the server\'s list only and writes nothing, so the caller decides whether to download', async () => {
    const store = memStore();
    const r = await build('1.0.4', { 'pack.json': '{}', 'a.bin': 'A' });
    const fetched: string[] = [];

    const res = await checkContent(opts(store, r, fetched));

    expect(res).toMatchObject({ kind: 'update', remote: { version: '1.0.4' } });
    expect(fetched).toEqual(['manifest.json']);
    expect(store.paths('write')).toEqual([]);
    expect(store.paths('remove')).toEqual([]);
    expect(store.files.size).toBe(0);
  });

  it('a release that is already installed, or older -> none', async () => {
    const store = memStore();
    const r = await build('1.0.4', { 'pack.json': '{}' });
    await install(store, r);
    expect(await checkContent(opts(store, r))).toEqual({ kind: 'none' });
    expect(await checkContent(opts(store, await build('1.0.3', { 'pack.json': '{"older":1}' })))).toEqual({ kind: 'none' });
  });

  it('counts the files whose content is in neither list: a release that only changes the script is pack.json alone', async () => {
    // Arrange
    const store = memStore();
    await install(store, await build('1.0.0', { 'art/a/a.png': 'AAAA', 'art/b/b.png': 'BBBBBB', 'pack.json': packJson('v1') }));
    const script = await build('1.0.1', { 'art/a/a.png': 'AAAA', 'art/b/b.png': 'BBBBBB', 'pack.json': packJson('v2 script') });

    // Act
    const found = await checkContent(opts(store, script));

    // Assert
    expect(found).toMatchObject({ kind: 'update', bytes: packJson('v2 script').length, count: 1 });
  });

  it('does not count what an earlier download already holds', async () => {
    const store = memStore();
    await install(store, await build('1.0.0', { 'art/a/a.png': 'AAAA', 'pack.json': packJson('v1') }));
    expect(await stage(store, await build('1.0.1', { 'art/a/a.png': 'AAAA', 'art/b/b.png': 'BBBBBB', 'pack.json': packJson('v2') }))).toBe('staged');
    const v3 = await build('1.0.2', { 'art/a/a.png': 'AAAA', 'art/b/b.png': 'BBBBBB', 'art/c/c.png': 'CC', 'pack.json': packJson('v3') });

    expect(await checkContent(opts(store, v3))).toMatchObject({ kind: 'update', bytes: packJson('v3').length + 2, count: 2 });
  });

  it('counts a picture that moved to another path with the same content as held', async () => {
    const store = memStore();
    await install(store, await build('1.0.0', { 'art/a/old_key.png': 'AAAA', 'pack.json': packJson('v1') }));
    const v2 = await build('1.0.1', { 'art/a/new_key.png': 'AAAA', 'pack.json': packJson('v2') });

    expect(await checkContent(opts(store, v2))).toMatchObject({ kind: 'update', bytes: packJson('v2').length, count: 1 });
    const fetched: string[] = [];
    expect(await stage(store, v2, fetched)).toBe('staged');
    expect(fetched).toEqual(['pack.json']);
  });

  it('drops every `at` of the server\'s manifest: the server cannot say where the device keeps a file', async () => {
    const store = memStore();
    const r = await build('1.0.0', { 'pack.json': '{}', 'img/a.png': 'A' });
    const sly: Release = { manifest: { ...r.manifest, files: r.manifest.files.map((f) => ({ ...f, at: 'packs/adult/1.0.0/planted' })) }, bytes: r.bytes };

    const found = await checkContent(opts(store, sly));

    expect(found).toMatchObject({ kind: 'update' });
    expect((found as { remote: Manifest }).remote).toEqual(r.manifest);
  });

  it('reads an install from a build before this store as installed', async () => {
    const store = memStore();
    const v1 = await build('1.0.0', { 'art/a/a.png': 'AAAA', 'pack.json': packJson('v1') });
    installOld(store, v1);

    expect(await checkContent(opts(store, v1))).toEqual({ kind: 'none' });
    const v2 = await build('1.0.1', { 'art/a/a.png': 'AAAA', 'pack.json': packJson('v2') });
    expect(await checkContent(opts(store, v2))).toMatchObject({ kind: 'update', bytes: packJson('v2').length, count: 1 });
  });
});
