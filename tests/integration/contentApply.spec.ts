// Playwright: a content release downloaded during a launch shows in that launch
// (src/core/contentApply.ts, src/scenes/contentWatch.ts, docs/handoff/06-distribution.md §5).
// Once the download and its checks have installed the release, the game waits for the title or the
// lobby with nothing open, saves, reloads the page once and comes back to the same screen with the
// note "새 콘텐츠를 적용했어요". A release that fails its checks changes nothing and never reloads;
// a battle or a run is never interrupted: the release waits until the player is back in the lobby.
// The checks repeat while the game runs (src/core/updateWatch.ts; ?updateEvery and ?updateGap
// shorten them here), so a release published while the game is open shows the same way.
// The server is the test seam window.__funchContent (src/env.d.ts): an in-page map of the release's
// files, set again on every load of the page. The release is a dummy: an empty pack and a 4×6 PNG.
import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive, hold, open, seed, seedSave, state, tap, type BaseState } from './game';
import { takeFirst } from './play';
import type { Screens } from './screens';

const meta = (JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as { meta: { appVersion: string; contentPackId: string } }).meta;
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { joins?: unknown[] }>;
/** Characters who are with the player from the start (as run.spec.ts picks its party). */
const roster = Object.keys(characters).filter(id => !characters[id].joins?.length);

/** A 4×6 solid PNG: no bundled picture has that size, so a texture of it came from the release. */
const TINY = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAGCAIAAABrW6giAAAAFElEQVR4nGM8EaDBAANMDEiAHA4AYcIBTILgGfkAAAAASUVORK5CYII=', 'base64');
/** Where the stand-in server is (never reached: the seam's fetchBytes answers from the map). */
const SERVER = 'https://content.test/live';
const NOTE = '새 콘텐츠를 적용했어요';

type Content = { contentNote?: string | null; content?: { pending: string | null } };
type View = Screens & BaseState & Content;

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

/**
 * The files of a release as the publish tool lays them out (src/core/distribution.ts buildRelease):
 * manifest.json, pack.json (a pack with nothing in it) and art/<sha12>/<key>.<ext>, by URL, base64.
 * `listed` (default: the bytes) is what the manifest describes, so a test can serve a changed file.
 */
function release(version: string, art: Record<string, { data: Buffer; listed?: Buffer }>): Record<string, string> {
  const pack = Buffer.from(JSON.stringify({
    id: meta.contentPackId, version,
    characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [], scripts: {},
  }), 'utf8');
  const entries = [{ path: 'pack.json', data: pack, listed: pack }];
  for (const [name, a] of Object.entries(art)) {
    const listed = a.listed ?? a.data, [key, ext] = name.split('.');
    entries.push({ path: `art/${sha(listed).slice(0, 12)}/${key}.${ext}`, data: a.data, listed });
  }
  const manifest = {
    packId: meta.contentPackId, version, minAppVersion: meta.appVersion,
    files: entries.map(e => ({ path: e.path, sha256: sha(e.listed), size: e.listed.length })),
  };
  return Object.fromEntries([
    [`${SERVER}/manifest.json`, Buffer.from(JSON.stringify(manifest), 'utf8').toString('base64')],
    ...entries.map(e => [`${SERVER}/${e.path}`, e.data.toString('base64')]),
  ]);
}

/** Serves `files` to the game on this and every later load of the page (publish() swaps them until the next load). */
async function serve(page: Page, files: Record<string, string>): Promise<void> {
  await page.addInitScript((f: Record<string, string>) => {
    const w = window as unknown as { __srv: Record<string, string> };
    w.__srv = f;
    window.__funchContent = {
      baseUrl: 'https://content.test/live',
      fetchBytes: async (url: string) => {
        const b64 = w.__srv[url];
        if (b64 === undefined) throw new Error(`not on the stand-in server: ${url}`);
        return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      },
    };
  }, files);
}

/** Puts a new release on the stand-in server while the game runs (as the publish workflow would). */
const publish = (page: Page, files: Record<string, string>): Promise<void> =>
  page.evaluate(f => { (window as unknown as { __srv: Record<string, string> }).__srv = f; }, files);

/** Counts the loads of the game page (the first one and every reload). */
function loads(page: Page): { n: number } {
  const count = { n: 0 };
  page.on('load', () => { count.n += 1; });
  return count;
}

/** The launch's content update results, as Boot logs them ("content update: <result>…"). */
function updates(page: Page): string[] {
  const seen: string[] = [];
  page.on('console', m => {
    const t = m.text();
    if (t.startsWith('content update: ')) seen.push(t.slice('content update: '.length).split(' ')[0]);
  });
  return seen;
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

test('@dist a release installed during the launch shows on the title after one reload, with a note', async ({ page }) => {
  await seed(page, seedSave({ currency: 77 }));
  await serve(page, release('1.0.2', { 'title_key.png': { data: TINY } }));
  const loaded = loads(page), results = updates(page);
  const errors = await open(page, 'seed=1');
  await expect.poll(() => loaded.n, { timeout: 15_000 }).toBe(2);
  await expect(page.locator('#content-note')).toHaveText(NOTE);
  await expect.poll(async () => (await stateNow(page))?.title?.ready ?? false, { timeout: 10_000 }).toBe(true);
  if (await page.locator('#content-note').isVisible()) await page.screenshot({ path: `${EVIDENCE}/content-applied-title.png` });
  const s = await state<View>(page);
  expect(s.scene).toBe('Title');
  expect(s.contentNote).toBe('1.0.2');
  expect(s.content).toEqual({ pending: null });
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(s.title!.art).toBe('title_key');
  expect(s.progress?.currency).toBe(77); // the save came through the reload
  // Once: the reloaded launch finds the release installed and never reloads again.
  await expect.poll(() => results, { timeout: 10_000 }).toEqual(['updated', 'none']);
  await page.waitForTimeout(2000);
  expect(loaded.n).toBe(2);
  await expect(page.locator('#content-note')).toHaveCount(0, { timeout: 5_000 });
  expect(errors).toEqual([]);
});

test('@dist a release whose files fail the checks changes nothing: no reload, no note, the old pictures stay', async ({ page }) => {
  await seed(page, seedSave());
  await serve(page, release('1.0.2', { 'title_key.png': { data: Buffer.from('not the picture'), listed: TINY } }));
  const loaded = loads(page), results = updates(page);
  const errors = await open(page, 'seed=1');
  await arrive<View>(page, 'Title');
  await expect.poll(() => results, { timeout: 10_000 }).toEqual(['failed']);
  await page.waitForTimeout(1500);
  const s = await state<View>(page);
  expect(loaded.n).toBe(1);
  expect(s.content).toEqual({ pending: null });
  expect(s.contentNote).toBeNull();
  await expect(page.locator('#content-note')).toHaveCount(0);
  expect(await textureSize(page, 'title_key')).not.toEqual({ w: 4, h: 6 });
  expect(errors).toEqual([]);
});

test('@dist a release installed during a run waits for the lobby, then reloads once and comes back to the lobby', async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: [roster[0]], currency: 55 }));
  await serve(page, release('1.0.2', { 'title_key.png': { data: TINY } }));
  const loaded = loads(page), results = updates(page);
  const errors = await open(page, 'scene=Run&seed=1');
  await takeFirst(page); // the hunt opens on an augment pick
  let s = await arrive<View>(page, 'Run');
  await expect.poll(async () => (await state<View>(page)).content?.pending ?? null, { timeout: 10_000 }).toBe('1.0.2');
  expect(results).toEqual(['updated']);
  await page.waitForTimeout(1200); // the run screen is never interrupted
  expect(loaded.n).toBe(1);
  expect((await state<View>(page)).scene).toBe('Run');
  await hold(page, s.run!.abandon.rect, () => expect.poll(async () => (await state<View>(page)).scene, { timeout: 15_000 }).toBe('Result'));
  s = await arrive<View>(page, 'Result');
  await page.waitForTimeout(1200); // nor the result
  expect(loaded.n).toBe(1);
  await tap(page, s.result!.cta.rect);
  await expect.poll(() => loaded.n, { timeout: 15_000 }).toBe(2);
  await expect(page.locator('#content-note')).toHaveText(NOTE);
  await expect.poll(async () => (await stateNow(page))?.lobby?.ready ?? false, { timeout: 10_000 }).toBe(true);
  s = await state<View>(page);
  expect(s.scene).toBe('Lobby'); // back where it was, not the address's scene=Run
  expect(s.contentNote).toBe('1.0.2');
  expect(s.progress?.currency).toBe(55);
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  await expect.poll(() => results, { timeout: 10_000 }).toEqual(['updated', 'none']);
  await page.waitForTimeout(1500);
  expect(loaded.n).toBe(2);
  expect(errors).toEqual([]);
});

test('@dist a release published while the game is open is found by a later check and shown on the title', async ({ page }) => {
  await seed(page, seedSave());
  await serve(page, {}); // nothing published yet
  const loaded = loads(page), results = updates(page);
  const errors = await open(page, 'seed=1&updateEvery=700');
  await arrive<View>(page, 'Title');
  await expect.poll(() => results.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  expect(new Set(results)).toEqual(new Set(['offline']));
  expect(loaded.n).toBe(1);
  await publish(page, release('1.0.3', { 'title_key.png': { data: TINY } }));
  await expect.poll(() => loaded.n, { timeout: 10_000 }).toBe(2);
  await expect(page.locator('#content-note')).toHaveText(NOTE);
  await expect.poll(async () => (await stateNow(page))?.title?.ready ?? false, { timeout: 10_000 }).toBe(true);
  const s = await state<View>(page);
  expect(s.contentNote).toBe('1.0.3');
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(results).toContain('updated');
  await page.waitForTimeout(2000); // the checks go on (the page's server is empty again): no second reload
  expect(loaded.n).toBe(2);
  expect(errors).toEqual([]);
});

test('@dist coming back to the game checks at once; a release that fails is not downloaded again and again', async ({ page }) => {
  await seed(page, seedSave());
  await serve(page, {});
  const loaded = loads(page), results = updates(page);
  // Checks only at launch and on coming back (the interval is longer than the test).
  const errors = await open(page, 'seed=1&updateEvery=600000&updateGap=300');
  await arrive<View>(page, 'Title');
  await expect.poll(() => results, { timeout: 10_000 }).toEqual(['offline']);
  const back = (): Promise<void> => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  // A broken release: its picture does not match the manifest.
  await publish(page, release('1.0.4', { 'title_key.png': { data: Buffer.from('not the picture'), listed: TINY } }));
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(400);
    await back();
    await expect.poll(() => results.length, { timeout: 5_000 }).toBe(i + 2);
  }
  expect(results).toEqual(['offline', 'failed', 'failed', 'failed', 'skipped']);
  expect(loaded.n).toBe(1);
  // A good release next: found on the next return, shown once.
  await publish(page, release('1.0.5', { 'title_key.png': { data: TINY } }));
  await page.waitForTimeout(400);
  await back();
  await expect.poll(() => loaded.n, { timeout: 10_000 }).toBe(2);
  await expect(page.locator('#content-note')).toHaveText(NOTE);
  await expect.poll(async () => (await stateNow(page))?.title?.ready ?? false, { timeout: 10_000 }).toBe(true);
  expect((await state<View>(page)).contentNote).toBe('1.0.5');
  expect(errors).toEqual([]);
});
