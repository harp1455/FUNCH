// Playwright: the content store on the device, seen from the game (src/core/update.ts,
// spec 2026-12-26-first-run-and-content-download §3.4, §5). A phone updated from an older build
// holds its content as that build installed it: every file under packs/<packId>/<version>/
// (game.ts seedPack writes exactly that). A release that changes one picture must fetch that
// picture and pack.json only, leave the unchanged picture where it lies (no copy, no move), and
// after 지금 적용 and its one reload show both. The server is the test seam window.__funchContent, which here also
// reports every address it is asked for. The pack is a dummy: nothing in it but three tiny PNGs.
import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { arrive, open, seed, seedPack, seedSave, state, tap, type BaseState } from './game';
import { contentLog } from './contentServer';
import type { Screens } from './screens';

const meta = (JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as { meta: { appVersion: string; contentPackId: string } }).meta;
/** Where the stand-in server is (never reached: the seam's fetchBytes answers from the map). */
const SERVER = 'https://content.test/live';
/** The pack's folder in the web file store (IndexedDB `funch-files` / `files`). */
const DIR = `packs/${meta.contentPackId}`;

type View = Screens & BaseState & { contentNote?: string | null; content?: { pending: string | null } };

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

/** A solid PNG of `w`×`h`: no bundled picture has such a size, so a texture of it came from the pack. */
function png(w: number, h: number, rgb: readonly [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const len = Buffer.alloc(4), sum = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8; // bits per channel
  head[9] = 2; // RGB
  const row = Buffer.from([0, ...Array.from({ length: w }, () => [...rgb]).flat()]);
  const rows = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const OLD_TITLE = { w: 4, h: 6, data: png(4, 6, [40, 60, 90]) };
const NEW_TITLE = { w: 5, h: 3, data: png(5, 3, [200, 120, 40]) };
const THUMB = { w: 7, h: 2, data: png(7, 2, [60, 160, 120]) };

/** A pack with nothing in it but its pictures. Dummy. */
const pack = (version: string): { id: string; version: string } & Record<string, unknown> => ({
  id: meta.contentPackId, version,
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [], scripts: {},
});

/** A picture's path in a release (src/core/distribution.ts): art/<first 12 of its sha256>/<key>.<ext>. */
const artPath = (name: string, data: Buffer): string => `art/${sha(data).slice(0, 12)}/${name}`;

/** The files of a release as the publish tool lays them out, by address, base64. */
function release(version: string, art: Record<string, Buffer>): Record<string, string> {
  const entries = [
    ...Object.entries(art).map(([name, data]) => ({ path: artPath(name, data), data })),
    { path: 'pack.json', data: Buffer.from(JSON.stringify(pack(version)), 'utf8') },
  ].sort((a, b) => (a.path < b.path ? -1 : 1)); // sorted, as the server's manifest is: pictures before pack.json
  const manifest = {
    packId: meta.contentPackId, version, minAppVersion: meta.appVersion,
    files: entries.map(e => ({ path: e.path, sha256: sha(e.data), size: e.data.length })),
  };
  return Object.fromEntries([
    [`${SERVER}/manifest.json`, Buffer.from(JSON.stringify(manifest), 'utf8').toString('base64')],
    ...entries.map(e => [`${SERVER}/${e.path}`, e.data.toString('base64')]),
  ]);
}

/** Serves `files` on this and every later load of the page; every address asked for is pushed onto the returned list. */
async function serve(page: Page, files: Record<string, string>): Promise<string[]> {
  const asked: string[] = [];
  await page.exposeFunction('__asked', (url: string) => { asked.push(url); });
  await page.addInitScript((f: Record<string, string>) => {
    window.__funchContent = {
      baseUrl: 'https://content.test/live',
      fetchBytes: async (url: string) => {
        await (window as unknown as { __asked: (url: string) => Promise<void> }).__asked(url);
        const b64 = f[url];
        if (b64 === undefined) throw new Error(`not on the stand-in server: ${url}`);
        return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      },
    };
  }, files);
  return asked;
}

/** Counts the loads of the game page (the first one and every reload). */
function loads(page: Page): { n: number } {
  const count = { n: 0 };
  page.on('load', () => { count.n += 1; });
  return count;
}

/** window.game.state, or null while the page is between documents (a reload under way). */
const stateNow = (page: Page): Promise<View | null> => page.evaluate(() => (window.game?.state ?? null) as View | null).catch(() => null);

/** The size of texture `key` (0×0 when there is none). */
const textureSize = (page: Page, key: string): Promise<{ w: number; h: number }> => page.evaluate(k => {
  const g = window.__phaserGame;
  if (!g || !g.textures.exists(k)) return { w: 0, h: 0 };
  const src = g.textures.get(k).getSourceImage() as { width: number; height: number };
  return { w: src.width, h: src.height };
}, key);

/** What the web file store holds: every path, and the installed list (the pointer) as text. */
const stored = (page: Page, pointer: string): Promise<{ paths: string[]; pointer: string | null }> => page.evaluate(p => new Promise<{ paths: string[]; pointer: string | null }>((done, fail) => {
  const req = indexedDB.open('funch-files', 1);
  req.onerror = () => fail(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const files = db.transaction('files', 'readonly').objectStore('files');
    const keys = files.getAllKeys(), list = files.get(p);
    list.onerror = () => fail(list.error);
    list.onsuccess = () => {
      db.close();
      const bytes = list.result as Uint8Array | undefined;
      done({ paths: (keys.result as string[]).sort(), pointer: bytes ? new TextDecoder().decode(bytes) : null });
    };
  };
}), pointer);

test('@dist an install from an older build is updated by fetching only the changed picture; the unchanged one stays where it was and still shows', async ({ page }) => {
  // Arrange: 1.0.1 as an older build installed it; the server has 1.0.2 with another title picture.
  await seedPack(page, pack('1.0.1'), { 'title_key.png': { data: OLD_TITLE.data }, 'thumb_test_01.png': { data: THUMB.data } });
  await seed(page, seedSave({ currency: 77 }));
  const asked = await serve(page, release('1.0.2', { 'title_key.png': NEW_TITLE.data, 'thumb_test_01.png': THUMB.data }));
  const loaded = loads(page), log = contentLog(page);
  const oldThumb = `${DIR}/1.0.1/${artPath('thumb_test_01.png', THUMB.data)}`;

  // Act: the title fetches the small release quietly and asks; 지금 적용 reloads once, and the
  // reloaded launch switches to it.
  const errors = await open(page, 'seed=1');
  await expect.poll(async () => (await stateNow(page))?.title?.content?.action.enabled ?? false, { timeout: 15_000 }).toBe(true);
  expect((await state<View>(page)).title!.content!.phase).toBe('ready');
  await tap(page, (await state<View>(page)).title!.content!.action.rect);
  await expect.poll(() => loaded.n, { timeout: 15_000 }).toBe(2);
  await expect.poll(async () => (await stateNow(page))?.title?.ready ?? false, { timeout: 10_000 }).toBe(true);
  await expect.poll(() => log, { timeout: 10_000 }).toEqual(['check: update 1.0.2', 'download: staged 1.0.2', 'commit: committed 1.0.2', 'check: none']);

  // Assert: only pack.json and the changed picture were fetched (pack.json first), each once.
  const fetched = asked.filter(url => !url.endsWith('/manifest.json'));
  expect(fetched).toEqual([`${SERVER}/pack.json`, `${SERVER}/${artPath('title_key.png', NEW_TITLE.data)}`]);
  // Both pictures show: the new title picture and the unchanged thumbnail.
  const s = await state<View>(page);
  expect(s.scene).toBe('Title');
  expect(s.contentNote).toBe('1.0.2');
  expect(s.title!.art).toBe('title_key');
  expect(await textureSize(page, 'title_key')).toEqual({ w: NEW_TITLE.w, h: NEW_TITLE.h });
  expect(await textureSize(page, 'thumb_test_01')).toEqual({ w: THUMB.w, h: THUMB.h });
  expect(s.progress?.currency).toBe(77);
  // On the device: the unchanged picture is the old file in its old place, the two fetched files
  // are kept by their sha256, and what 1.0.1 alone used is gone. Nothing else is left.
  const device = await stored(page, `${DIR}/manifest.json`);
  expect(device.paths).toEqual([
    oldThumb,
    `${DIR}/files/${sha(Buffer.from(JSON.stringify(pack('1.0.2')), 'utf8'))}`,
    `${DIR}/files/${sha(NEW_TITLE.data)}`,
    `${DIR}/manifest.json`,
  ].sort());
  const list = JSON.parse(device.pointer!) as { version: string; files: { path: string; at?: string }[] };
  expect(list.version).toBe('1.0.2');
  expect(list.files.find(f => f.path.endsWith('thumb_test_01.png'))!.at).toBe(oldThumb);
  expect(errors).toEqual([]);
});
