// Vitest: the distribution server's layout (src/core/distribution.ts) — the address the game
// checks, the release the content workflow builds from the upload folder, and the pictures an
// installed pack brings, read back from the file store and checked. Pure: an in-memory store.
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { packProblems } from '../../../src/core/boot';
import {
  base64ToBytes, buildRelease, contentBaseUrl, emptyPack, installedArt, installedSound, packArt, packSound, sha256Hex,
  SOUND_MAX_BYTES,
} from '../../../src/core/distribution';
import { commitStaged, fileAt, isManifest, readLocalManifest, stageUpdate, type FileStore, type Manifest } from '../../../src/core/update';

const enc = new TextEncoder();

function memStore(): FileStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async read(p) { return files.get(p) ?? null; },
    async write(p, d) { files.set(p, d); },
    async remove(p) { files.delete(p); },
    async rename(from, to) { files.set(to, files.get(from)!); files.delete(from); },
    async size(p) { return files.get(p)?.length ?? null; },
  };
}

type Built = Awaited<ReturnType<typeof buildRelease>>;

/** Installs `release` into `store` the way the game does: downloaded (stageUpdate), then switched to at the next start (commitStaged). */
async function install(store: FileStore, release: Built): Promise<void> {
  const byUrl = new Map(release.files.map(f => [`https://cdn.example/live/${f.path}`, f.data]));
  expect(await stageUpdate({ baseUrl: 'https://cdn.example/live', remote: release.manifest, fetchBytes: async url => byUrl.get(url)!, store })).toBe('staged');
  expect(await commitStaged({ store, packId: release.manifest.packId })).toEqual({ kind: 'committed', version: release.manifest.version });
}

/** Puts `release` in `store` the way builds before the content store did: every file under packs/<packId>/<version>/, a pointer with no `at`. */
function installOld(store: ReturnType<typeof memStore>, release: Built): void {
  const { packId, version } = release.manifest;
  for (const f of release.files) store.files.set(`packs/${packId}/${version}/${f.path}`, f.data);
  store.files.set(`packs/${packId}/manifest.json`, enc.encode(JSON.stringify(release.manifest)));
}

const TAEHO = enc.encode('taeho picture bytes');
const IJUN = enc.encode('ijun picture bytes');

describe('contentBaseUrl', () => {
  it('joins the build\'s server root and the content path', () => {
    expect(contentBaseUrl('https://cdn.example.com', '', 'funch/live')).toBe('https://cdn.example.com/funch/live');
    expect(contentBaseUrl('https://cdn.example.com/', '', '/funch/live/')).toBe('https://cdn.example.com/funch/live');
  });

  it('prefers an address set in config (a test server)', () => {
    expect(contentBaseUrl('https://cdn.example.com', 'http://localhost:8080/c', 'funch/live')).toBe('http://localhost:8080/c');
  });

  it('adds https:// to a root given as a bare domain (how a dashboard often shows it)', () => {
    expect(contentBaseUrl('cdn.example.com', '', 'funch/live')).toBe('https://cdn.example.com/funch/live');
    expect(contentBaseUrl('http://localhost:8080', '', 'funch/live')).toBe('http://localhost:8080/funch/live');
  });

  it('is empty (updates off) when the build has no root and config none', () => {
    expect(contentBaseUrl('', '', 'funch/live')).toBe('');
    expect(contentBaseUrl('  ', ' ', 'funch/live')).toBe('');
  });
});

describe('base64ToBytes', () => {
  it('decodes what the Android plugin sends', () => {
    expect([...base64ToBytes('AAEC/w==')]).toEqual([0, 1, 2, 255]);
    expect(base64ToBytes('').length).toBe(0);
  });
});

describe('buildRelease', () => {
  it('puts each picture under art/<sha12>/<key>.<ext> and lists every file with its sha256 and size', async () => {
    const r = await buildRelease({
      packId: 'adult', version: '1.0.3', minAppVersion: '0.1.0',
      upload: [{ name: 'art/taeho_default_neutral.webp', data: TAEHO }, { name: 'art/ijun_bust_neutral.png', data: IJUN }],
    });
    const sha = (await sha256Hex(TAEHO)).slice(0, 12);
    expect(r.files.map(f => f.path)).toEqual([
      `art/${(await sha256Hex(IJUN)).slice(0, 12)}/ijun_bust_neutral.png`, `art/${sha}/taeho_default_neutral.webp`, 'pack.json',
    ].sort());
    expect(isManifest(r.manifest)).toBe(true);
    expect(r.manifest).toMatchObject({ packId: 'adult', version: '1.0.3', minAppVersion: '0.1.0' });
    const taeho = r.manifest.files.find(f => f.path.endsWith('taeho_default_neutral.webp'))!;
    expect(taeho).toEqual({ path: `art/${sha}/taeho_default_neutral.webp`, sha256: await sha256Hex(TAEHO), size: TAEHO.length });
    expect(r.skipped).toEqual([]);
  });

  it('keeps a picture\'s path while its bytes stay the same, and moves it when they change', async () => {
    const a = await buildRelease({ packId: 'adult', version: '1.0.1', minAppVersion: '0.1.0', upload: [{ name: 'art/title_key.webp', data: TAEHO }] });
    const b = await buildRelease({ packId: 'adult', version: '1.0.2', minAppVersion: '0.1.0', upload: [{ name: 'art/title_key.webp', data: TAEHO }] });
    const c = await buildRelease({ packId: 'adult', version: '1.0.3', minAppVersion: '0.1.0', upload: [{ name: 'art/title_key.webp', data: IJUN }] });
    expect(b.files[0].path).toBe(a.files[0].path);
    expect(c.files[0].path).not.toBe(a.files[0].path);
  });

  it('brings an empty pack the game can boot with when the upload folder has no pack.json', async () => {
    const r = await buildRelease({ packId: 'adult', version: '1.0.4', minAppVersion: '0.1.0', upload: [] });
    const pack = JSON.parse(new TextDecoder().decode(r.files.find(f => f.path === 'pack.json')!.data));
    expect(pack).toEqual(emptyPack('adult', '1.0.4'));
    expect(packProblems(loadBasePack(), pack)).toEqual([]);
  });

  it('gives an empty pack an empty set of season events, which every build boots with', () => {
    // Act
    const pack = emptyPack('adult', '1.0.4');

    // Assert
    expect(pack.events).toEqual({});
    expect(packProblems(loadBasePack(), pack)).toEqual([]);
  });

  it('uses the upload folder\'s pack.json as it is', async () => {
    const own = enc.encode('{"id":"adult","version":"9.9.9"}');
    const r = await buildRelease({ packId: 'adult', version: '1.0.5', minAppVersion: '0.1.0', upload: [{ name: 'pack.json', data: own }] });
    expect(r.files).toEqual([{ path: 'pack.json', data: own }]);
  });

  it('leaves out (and names) files that are not pictures with a usable name', async () => {
    const r = await buildRelease({
      packId: 'adult', version: '1.0.6', minAppVersion: '0.1.0',
      upload: [
        { name: 'art/Taeho Bust.webp', data: TAEHO }, { name: 'art/notes.txt', data: TAEHO },
        { name: 'art/sub/deep.webp', data: TAEHO }, { name: 'readme.md', data: TAEHO },
        { name: 'art/ok_one.webp', data: TAEHO }, { name: 'art/ok_one.png', data: IJUN },
        { name: 'art/raw_mujin_beast_front.webp', data: TAEHO }, // an original still to be fitted
      ],
    });
    expect(r.skipped).toEqual(['art/Taeho Bust.webp', 'art/notes.txt', 'art/sub/deep.webp', 'readme.md', 'art/ok_one.png', 'art/raw_mujin_beast_front.webp']);
    expect(r.files.map(f => f.path).filter(p => p !== 'pack.json')).toHaveLength(1);
  });
});

describe('packArt and installedArt', () => {
  it('finds the pictures a manifest lists by key, ignoring other files', async () => {
    const r = await buildRelease({ packId: 'adult', version: '1.0.7', minAppVersion: '0.1.0', upload: [{ name: 'art/title_key.webp', data: TAEHO }] });
    const m: Manifest = { ...r.manifest, files: [...r.manifest.files, { path: 'art/title_key.webp', sha256: '0'.repeat(64), size: 1 }] };
    expect([...packArt(m).keys()]).toEqual(['title_key']);
  });

  it('reads back the installed pack\'s pictures, checked against the manifest', async () => {
    const store = memStore();
    const r = await buildRelease({
      packId: 'adult', version: '1.0.8', minAppVersion: '0.1.0',
      upload: [{ name: 'art/taeho_default_neutral.webp', data: TAEHO }, { name: 'art/title_key.webp', data: IJUN }],
    });
    await install(store, r);
    const got = await installedArt(store, 'adult');
    expect(got.failed).toEqual([]);
    expect([...got.files.keys()].sort()).toEqual(['taeho_default_neutral', 'title_key']);
    expect([...got.files.get('title_key')!]).toEqual([...IJUN]);
  });

  it('leaves out a picture whose bytes changed on the device, and gives nothing when no pack is installed', async () => {
    const store = memStore();
    const r = await buildRelease({ packId: 'adult', version: '1.0.9', minAppVersion: '0.1.0', upload: [{ name: 'art/title_key.webp', data: TAEHO }] });
    await install(store, r);
    const installed = (await readLocalManifest(store, 'adult'))!;
    store.files.set(fileAt(installed, installed.files.find(f => f.path === r.files[0].path)!), enc.encode('broken'));
    expect(await installedArt(store, 'adult')).toEqual({ files: new Map(), failed: ['title_key'] });
    expect(await installedArt(memStore(), 'adult')).toEqual({ files: new Map(), failed: [] });
    // only what is asked for is read: a broken picture nobody wants is not even looked at
    expect(await installedArt(store, 'adult', key => key !== 'title_key')).toEqual({ files: new Map(), failed: [] });
  });

  it('reads the pictures of an install from a build before the content store, where they lie', async () => {
    // Arrange
    const store = memStore();
    const r = await buildRelease({
      packId: 'adult', version: '1.0.8', minAppVersion: '0.1.0',
      upload: [{ name: 'art/taeho_default_neutral.webp', data: TAEHO }, { name: 'art/title_key.webp', data: IJUN }],
    });
    installOld(store, r);

    // Act
    const got = await installedArt(store, 'adult');

    // Assert
    expect(got.failed).toEqual([]);
    expect([...got.files.keys()].sort()).toEqual(['taeho_default_neutral', 'title_key']);
    expect([...got.files.get('taeho_default_neutral')!]).toEqual([...TAEHO]);
  });

  it('after an update of such an install, reads the unchanged picture from its old place and the changed one from the new', async () => {
    // Arrange: 1.0.9 changes title_key only.
    const store = memStore();
    const old = await buildRelease({
      packId: 'adult', version: '1.0.8', minAppVersion: '0.1.0',
      upload: [{ name: 'art/taeho_default_neutral.webp', data: TAEHO }, { name: 'art/title_key.webp', data: IJUN }],
    });
    installOld(store, old);
    const next = await buildRelease({
      packId: 'adult', version: '1.0.9', minAppVersion: '0.1.0',
      upload: [{ name: 'art/taeho_default_neutral.webp', data: TAEHO }, { name: 'art/title_key.webp', data: enc.encode('a new title picture') }],
    });
    const taehoPath = old.files.find(f => f.path.endsWith('taeho_default_neutral.webp'))!.path;

    // Act
    await install(store, next);
    const got = await installedArt(store, 'adult');

    // Assert
    expect(got.failed).toEqual([]);
    expect([...got.files.get('taeho_default_neutral')!]).toEqual([...TAEHO]);
    expect(new TextDecoder().decode(got.files.get('title_key')!)).toBe('a new title picture');
    expect(store.files.has(`packs/adult/1.0.8/${taehoPath}`)).toBe(true); // not moved
    expect([...store.files.keys()].filter(p => p.startsWith('packs/adult/1.0.8/'))).toEqual([`packs/adult/1.0.8/${taehoPath}`]);
  });
});

/** Bytes that open like a sound file of `kind` (its header only; nothing here is ever played). */
function soundBytes(kind: 'mp3' | 'id3' | 'ogg' | 'm4a', tail = 'sound bytes'): Uint8Array {
  const head = kind === 'mp3' ? [0xff, 0xfb, 0x90, 0x64]
    : kind === 'id3' ? [...enc.encode('ID3'), 4, 0]
      : kind === 'ogg' ? [...enc.encode('OggS'), 0]
        : [0, 0, 0, 0x20, ...enc.encode('ftypM4A ')];
  return new Uint8Array([...head, ...enc.encode(tail)]);
}

describe('sound files in a release', () => {
  it('brings each sound under a path named by its bytes, like a picture', async () => {
    // Act
    const r = await buildRelease({
      packId: 'adult', version: '1.0.20', minAppVersion: '0.1.0',
      upload: [{ name: 'sound/bgm_lobby.mp3', data: soundBytes('id3') }, { name: 'sound/sfx_hit.ogg', data: soundBytes('ogg') }, { name: 'sound/sfx_door.m4a', data: soundBytes('m4a') }],
    });

    // Assert
    const paths = r.files.map(f => f.path).filter(p => p !== 'pack.json');
    expect(paths).toHaveLength(3);
    for (const p of paths) expect(p).toMatch(/^sound\/[0-9a-f]{12}\/(bgm_lobby\.mp3|sfx_hit\.ogg|sfx_door\.m4a)$/);
    expect(r.skipped).toEqual([]);
    expect(r.refused).toEqual({ tooBig: 0, notSound: 0 });
    expect(r.manifest.files.map(f => f.path)).toEqual([...r.manifest.files.map(f => f.path)].sort());
  });

  it('keeps one format of a name, mp3 before m4a before ogg, whatever order the upload lists them in', async () => {
    // Arrange: the workflow walks the folder sorted, so m4a comes first there
    const upload = [
      { name: 'sound/bgm_x.m4a', data: soundBytes('m4a') }, { name: 'sound/bgm_x.mp3', data: soundBytes('mp3') }, { name: 'sound/bgm_x.ogg', data: soundBytes('ogg') },
      { name: 'sound/bgm_y.ogg', data: soundBytes('ogg') }, { name: 'sound/bgm_y.m4a', data: soundBytes('m4a') },
    ];

    // Act
    const r = await buildRelease({ packId: 'adult', version: '1.0.21', minAppVersion: '0.1.0', upload });

    // Assert
    expect(r.files.map(f => f.path.replace(/^sound\/[0-9a-f]{12}\//, '')).filter(p => p !== 'pack.json').sort()).toEqual(['bgm_x.mp3', 'bgm_y.m4a']);
    expect(r.skipped.sort()).toEqual(['sound/bgm_x.m4a', 'sound/bgm_x.ogg', 'sound/bgm_y.ogg']);
  });

  it('leaves out a sound too big for a phone to fetch, or whose bytes are not that kind of sound, and counts each', async () => {
    // Arrange
    const big = new Uint8Array(SOUND_MAX_BYTES + 1);
    big.set(soundBytes('mp3'));

    // Act
    const r = await buildRelease({
      packId: 'adult', version: '1.0.22', minAppVersion: '0.1.0',
      upload: [
        { name: 'sound/bgm_big.mp3', data: big },
        { name: 'sound/sfx_fake.mp3', data: enc.encode('<html>not a sound</html>') },
        { name: 'sound/sfx_wrong.ogg', data: soundBytes('mp3') },
        { name: 'sound/sfx_ok.mp3', data: soundBytes('mp3') },
      ],
    });

    // Assert
    expect(r.files.map(f => f.path).filter(p => p.startsWith('sound/'))).toHaveLength(1);
    expect(r.refused).toEqual({ tooBig: 1, notSound: 2 });
    expect(r.skipped.sort()).toEqual(['sound/bgm_big.mp3', 'sound/sfx_fake.mp3', 'sound/sfx_wrong.ogg']);
  });

  it('a name whose mp3 is refused goes out in another format that passes', async () => {
    const r = await buildRelease({
      packId: 'adult', version: '1.0.29', minAppVersion: '0.1.0',
      upload: [{ name: 'sound/bgm_lobby.mp3', data: enc.encode('not a sound') }, { name: 'sound/bgm_lobby.ogg', data: soundBytes('ogg') }],
    });
    expect([...packSound(r.manifest).values()].map(f => f.path.replace(/^sound\/[0-9a-f]{12}\//, ''))).toEqual(['bgm_lobby.ogg']);
    expect(r.refused).toEqual({ tooBig: 0, notSound: 1 });
  });

  it('a sound at exactly the size limit still goes out', async () => {
    const at = new Uint8Array(SOUND_MAX_BYTES);
    at.set(soundBytes('ogg'));
    const r = await buildRelease({ packId: 'adult', version: '1.0.23', minAppVersion: '0.1.0', upload: [{ name: 'sound/bgm_at.ogg', data: at }] });
    expect(r.refused.tooBig).toBe(0);
    expect(r.files.some(f => f.path.endsWith('/bgm_at.ogg'))).toBe(true);
  });

  it('leaves out sounds whose name is not a key, a raw_ original, a type it does not take, and a folder inside', async () => {
    const r = await buildRelease({
      packId: 'adult', version: '1.0.24', minAppVersion: '0.1.0',
      upload: [
        { name: 'sound/Lobby Theme.mp3', data: soundBytes('mp3') }, { name: 'sound/raw_take1.mp3', data: soundBytes('mp3') },
        { name: 'sound/sfx_a.wav', data: soundBytes('mp3') }, { name: 'sound/sub/sfx_b.mp3', data: soundBytes('mp3') },
      ],
    });
    expect(r.files.map(f => f.path)).toEqual(['pack.json']);
    expect(r.skipped).toEqual(['sound/Lobby Theme.mp3', 'sound/raw_take1.mp3', 'sound/sfx_a.wav', 'sound/sub/sfx_b.mp3']);
    expect(r.refused).toEqual({ tooBig: 0, notSound: 0 });
  });

  it('a picture and a sound may share a name', async () => {
    const r = await buildRelease({
      packId: 'adult', version: '1.0.25', minAppVersion: '0.1.0',
      upload: [{ name: 'art/title_key.webp', data: TAEHO }, { name: 'sound/title_key.mp3', data: soundBytes('mp3') }],
    });
    expect(r.files.map(f => f.path).filter(p => p !== 'pack.json')).toHaveLength(2);
    expect([...packArt(r.manifest).keys()]).toEqual(['title_key']);
    expect([...packSound(r.manifest).keys()]).toEqual(['title_key']);
  });
});

describe('packSound and installedSound', () => {
  it('finds the sounds a manifest lists by name, and no picture among them', async () => {
    const r = await buildRelease({
      packId: 'adult', version: '1.0.26', minAppVersion: '0.1.0',
      upload: [{ name: 'art/title_key.webp', data: TAEHO }, { name: 'sound/sfx_door.m4a', data: soundBytes('m4a') }],
    });
    const m: Manifest = { ...r.manifest, files: [...r.manifest.files, { path: 'sound/sfx_flat.mp3', sha256: '0'.repeat(64), size: 1 }] };
    expect([...packSound(m).keys()]).toEqual(['sfx_door']);
    expect([...packArt(m).keys()]).toEqual(['title_key']);
  });

  it('reads back only the sounds asked for, checked against the manifest', async () => {
    // Arrange
    const store = memStore();
    const door = soundBytes('m4a', 'door'), hit = soundBytes('ogg', 'hit');
    const r = await buildRelease({
      packId: 'adult', version: '1.0.27', minAppVersion: '0.1.0',
      upload: [{ name: 'sound/sfx_door.m4a', data: door }, { name: 'sound/sfx_hit.ogg', data: hit }, { name: 'art/title_key.webp', data: TAEHO }],
    });
    await install(store, r);

    // Act
    const one = await installedSound(store, 'adult', key => key === 'sfx_hit');
    const all = await installedSound(store, 'adult');

    // Assert
    expect(one.failed).toEqual([]);
    expect([...one.files.keys()]).toEqual(['sfx_hit']);
    expect([...one.files.get('sfx_hit')!]).toEqual([...hit]);
    expect([...all.files.keys()].sort()).toEqual(['sfx_door', 'sfx_hit']);
  });

  it('leaves out a sound whose bytes changed on the device, and gives nothing when no pack is installed', async () => {
    const store = memStore();
    const r = await buildRelease({ packId: 'adult', version: '1.0.28', minAppVersion: '0.1.0', upload: [{ name: 'sound/sfx_hit.ogg', data: soundBytes('ogg') }] });
    await install(store, r);
    const installed = (await readLocalManifest(store, 'adult'))!;
    store.files.set(fileAt(installed, installed.files.find(f => f.path.startsWith('sound/'))!), enc.encode('broken'));
    expect(await installedSound(store, 'adult')).toEqual({ files: new Map(), failed: ['sfx_hit'] });
    expect(await installedSound(memStore(), 'adult')).toEqual({ files: new Map(), failed: [] });
  });
});
