// Shared Playwright helpers for the content checks (firstRun.spec.ts, contentApply.spec.ts): a
// stand-in content server in the page (the seam window.__funchContent, src/env.d.ts), dummy
// releases laid out as the publish tool writes them, and what Boot logs about content.
// Nothing leaves the machine: the seam's fetchBytes answers from an in-page map that is set again
// on every load of the page. The releases are dummies: an empty pack and 4×6 PNGs.
import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const meta = (JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as { meta: { appVersion: string; contentPackId: string } }).meta;

/** A 4×6 solid PNG: no bundled picture has that size, so a texture of it came from a release. */
export const TINY = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAGCAIAAABrW6giAAAAFElEQVR4nGM8EaDBAANMDEiAHA4AYcIBTILgGfkAAAAASUVORK5CYII=', 'base64');
/** A solid PNG of `w`×`h` in `rgb`: pictures with other bytes are stored apart (the store keeps files by their sha256). */
export function png(w: number, h: number, rgb: readonly [number, number, number]): Buffer {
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

/** Where the stand-in server is (never reached: the seam's fetchBytes answers from the map). */
export const SERVER = 'https://content.test/live';
/** What the note says after 지금 적용 (src/platform/contentNote.ts). */
export const NOTE = '새 콘텐츠를 적용했어요';

/** A pack with nothing in it (what a picture-only release brings). */
export const emptyPack = (version: string): Record<string, unknown> => ({
  id: meta.contentPackId, version,
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [], scripts: {},
});

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

/** A release on the stand-in server: its files by URL (base64), and what a first download fetches. */
export type Release = {
  version: string;
  files: Record<string, string>;
  /** The size of every file together (what a device with nothing fetches). */
  bytes: number;
  /** The URL of picture or sound `name` (e.g. 'title_key.png', 'bgm_lobby.mp3'). */
  url(name: string): string;
};

/**
 * Bytes that pass the publish tool's mp3 check (an ID3 tag's start), made here: no sound file is
 * ever kept in this repository. `n` tells two pieces apart (the store keeps files by their sha256).
 * The game never plays them in a check, which stands in for the browser's player.
 */
export function mp3(n = 0): Buffer {
  return Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([4, 0, 0, 0, 0, 0, 0, n & 255]), Buffer.alloc(64, 0xaa)]);
}

/**
 * A release as the publish tool lays it out (src/core/distribution.ts buildRelease): manifest.json,
 * pack.json, art/<sha12>/<key>.<ext> and sound/<sha12>/<key>.<ext>. `listed` (default: the bytes)
 * is what the manifest describes, so a test can serve a changed file. `opts.pack` replaces the
 * empty pack, `opts.minAppVersion` the app version the release asks for, `opts.sound` the sounds by
 * file name (e.g. 'bgm_lobby.mp3': mp3()).
 */
export function release(
  version: string,
  art: Record<string, { data: Buffer; listed?: Buffer }>,
  opts: { pack?: Record<string, unknown>; minAppVersion?: string; sound?: Record<string, Buffer> } = {},
): Release {
  const pack = Buffer.from(JSON.stringify(opts.pack ?? emptyPack(version)), 'utf8');
  const entries = [{ name: 'pack.json', path: 'pack.json', data: pack, listed: pack }];
  for (const [name, a] of Object.entries(art)) {
    const listed = a.listed ?? a.data, [key, ext] = name.split('.');
    entries.push({ name, path: `art/${sha(listed).slice(0, 12)}/${key}.${ext}`, data: a.data, listed });
  }
  for (const [name, data] of Object.entries(opts.sound ?? {})) {
    const [key, ext] = name.split('.');
    entries.push({ name, path: `sound/${sha(data).slice(0, 12)}/${key}.${ext}`, data, listed: data });
  }
  const manifest = {
    packId: meta.contentPackId, version, minAppVersion: opts.minAppVersion ?? meta.appVersion,
    files: entries.map(e => ({ path: e.path, sha256: sha(e.listed), size: e.listed.length })),
  };
  return {
    version,
    files: Object.fromEntries([
      [`${SERVER}/manifest.json`, Buffer.from(JSON.stringify(manifest), 'utf8').toString('base64')],
      ...entries.map(e => [`${SERVER}/${e.path}`, e.data.toString('base64')]),
    ]),
    bytes: entries.reduce((n, e) => n + e.listed.length, 0),
    url: name => `${SERVER}/${entries.find(e => e.name === name)!.path}`,
  };
}

/** The page's side of the stand-in server. */
type Srv = {
  files: Record<string, string>;
  /** Every URL asked for since this load of the page, in order. */
  fetched: string[];
  /** While set, every file but the list waits for it (a slow download the test lets go). */
  gate: Promise<void> | null;
  open: () => void;
};

/**
 * Serves `files` to the game on this and every later load of the page (publish() swaps them until
 * the next load). With `hold`, every file but the list waits until letGo().
 */
export async function serve(page: Page, files: Record<string, string>, opts: { hold?: boolean } = {}): Promise<void> {
  await page.addInitScript(({ f, hold }: { f: Record<string, string>; hold: boolean }) => {
    const srv: Srv = { files: f, fetched: [], gate: null, open: () => undefined };
    if (hold) srv.gate = new Promise<void>((r) => { srv.open = r; });
    (window as unknown as { __srv: Srv }).__srv = srv;
    window.__funchContent = {
      baseUrl: 'https://content.test/live',
      fetchBytes: async (url: string) => {
        srv.fetched.push(url);
        if (srv.gate && !url.endsWith('/manifest.json')) await srv.gate;
        const b64 = srv.files[url];
        if (b64 === undefined) throw new Error(`not on the stand-in server: ${url}`);
        return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      },
    };
  }, { f: files, hold: opts.hold ?? false });
}

/** Puts other files on the stand-in server while the game runs (as the publish workflow would). */
export const publish = (page: Page, files: Record<string, string>): Promise<void> =>
  page.evaluate((f) => { (window as unknown as { __srv: Srv }).__srv.files = f; }, files);

/** Lets the held downloads go on. */
export const letGo = (page: Page): Promise<void> => page.evaluate(() => {
  const srv = (window as unknown as { __srv: Srv }).__srv;
  srv.open();
  srv.gate = null;
});

/** The URLs asked of the stand-in server since this load of the page, without the server's address. */
export const fetched = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __srv: Srv }).__srv.fetched.map(u => u.replace('https://content.test/live/', '')));

/** Counts the loads of the game page (the first one and every reload). */
export function loads(page: Page): { n: number } {
  const count = { n: 0 };
  page.on('load', () => { count.n += 1; });
  return count;
}

/**
 * What Boot logs about content, in order, without the "content " in front: "check: update 1.0.2",
 * "download: staged 1.0.2", "commit: committed 1.0.2", "first run: staged".
 */
export function contentLog(page: Page): string[] {
  const seen: string[] = [];
  page.on('console', (m) => {
    const t = m.text();
    if (t.startsWith('content ')) seen.push(t.slice('content '.length));
  });
  return seen;
}

/** The size of texture `key` (0×0 when there is none). */
export const textureSize = (page: Page, key: string): Promise<{ w: number; h: number }> => page.evaluate((k) => {
  const g = window.__phaserGame;
  if (!g || !g.textures.exists(k)) return { w: 0, h: 0 };
  const src = g.textures.get(k).getSourceImage() as { width: number; height: number };
  return { w: src.width, h: src.height };
}, key);

/** What Boot publishes about the content state (window.game.state.content, .contentNote). */
export type ContentState = {
  contentNote?: string | null;
  content?: {
    pending: string | null;
    available: { version: string; bytes: number; count: number } | null;
    due: 'offer' | 'fetch' | 'ready' | null;
    downloading: boolean;
  };
};

/** The content state with nothing found, fetched or waiting. */
export const QUIET = { pending: null, available: null, due: null, downloading: false } as const;
