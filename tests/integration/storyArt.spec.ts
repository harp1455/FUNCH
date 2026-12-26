// Playwright: a story waiting for its own pictures on a slow device (src/ui/storyArtLoad.ts,
// StoryScene.loadPictures; spec 2026-12-26-first-run §3.8). The screen stays the wipe's colour and
// says '그림 불러오는 중' after a moment; a read that is still running after the first wait is waited
// for once more (not started again), and a picture that could not be read is read once more; after
// both waits the story starts with what stands in for the pictures that did not come. The slow
// device is the test seam window.__funchArtDelay (src/env.d.ts), awaited before the story reads its
// pictures, and ?artWait=<ms> shortens both waits (src/hook.ts). The story and its two tiny pictures
// are a test pack seeded into the web file store (game.ts seedPack); nothing of it is in data/.
import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive, expectInsideSafe, open, seed, seedPack, seedSave, state } from './game';
import type { Screens } from './screens';

/** A 4×6 solid PNG: no bundled picture has that size, so a texture of it came from the pack. */
const TINY = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAGCAIAAABrW6giAAAAFElEQVR4nGM8EaDBAANMDEiAHA4AYcIBTILgGfkAAAAASUVORK5CYII=', 'base64');
/** What the waiting screen says. */
const MARK = '그림 불러오는 중';
/** The test story: its first page stands on a background (by its place in words) under a CG. Dummy text. */
const ID = 'test_story_wait';
const PICTURES = ['bg_office_day', 'cg_test_wait'];
const pack = {
  id: 'adult', version: '1.0.3',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [ID]: { id: ID, kind: 'story', requires: [], script: ID, onComplete: {} } },
  scripts: { [ID]: [{ text: '[그림 대기 시험 0]', bg: '지부 1층 사무실, 아침', cg: 'cg_test_wait' }, { text: '[그림 대기 시험 끝]', end: true }] },
};

/** What the slow-device stand-in keeps on the page: each read it held, and a way to let them go. */
type Slow = { __artReads?: string[][]; __artRelease?: () => void };

/** The size of texture `key` (0×0 when there is none). */
const textureSize = (page: Page, key: string): Promise<{ w: number; h: number }> => page.evaluate(k => {
  const g = window.__phaserGame;
  if (!g || !g.textures.exists(k)) return { w: 0, h: 0 };
  const src = g.textures.get(k).getSourceImage() as { width: number; height: number };
  return { w: src.width, h: src.height };
}, key);

/** How many texts on screen say the mark. */
const marks = (s: Screens): number => (s.bounds ?? []).filter(b => b.name === `text:${MARK}`).length;

/** The test pack's pictures as installed: whole, but for `broken`, whose bytes on the device are not the picture's. */
const installed = (broken: string[] = []): Record<string, { data: Buffer; listed?: Buffer }> => Object.fromEntries(
  PICTURES.map(key => [`${key}.png`, broken.includes(key) ? { data: Buffer.from('not the picture yet'), listed: TINY } : { data: TINY }]),
);

/** Opens the lobby with the test pack installed (`art`) and `query` added to the address. */
async function lobby(page: Page, query = '', art = installed()): Promise<string[]> {
  await seedPack(page, pack, art);
  await seed(page, seedSave());
  const errors = await open(page, `scene=Lobby&seed=1${query ? `&${query}` : ''}`);
  await arrive<Screens>(page, 'Lobby');
  return errors;
}

/** Starts the test story from the screen that is up. */
const startStory = (page: Page): Promise<void> => page.evaluate(sceneId => {
  window.__phaserGame!.scene.getScenes(true)[0].scene.start('Story', { sceneId });
}, ID);

test('@story a slow read shows 그림 불러오는 중, is waited for into the second round, and then the story shows its pictures', async ({ page }) => {
  const errors = await lobby(page, 'artWait=6000');
  // A slow device: every read is held until the test lets it go.
  await page.evaluate(() => {
    const w = window as Window & Slow;
    w.__artReads = [];
    const held = new Promise<void>(done => { w.__artRelease = done; });
    window.__funchArtDelay = keys => { w.__artReads!.push([...keys]); return held; };
  });
  await startStory(page);

  // The first wait: nothing of the story is up, and the checks are told it is loading.
  await expect.poll(async () => (await state<Screens>(page)).story?.loading).toBe(true);
  let s = await state<Screens>(page);
  expect(s.scene).toBe('Story');
  expect(s.story).toEqual({ ready: false, loading: true, retry: 0 });
  // After a moment (config storyArtMarkMs) the screen says so, inside the safe area.
  await expect.poll(async () => marks(await state<Screens>(page))).toBe(1);
  s = await state<Screens>(page);
  expectInsideSafe(s);
  expect(s.bounds).toHaveLength(1);
  await page.screenshot({ path: `${EVIDENCE}/story-art-loading.png` });

  // The second round: the same read is waited for, not started again.
  await expect.poll(async () => (await state<Screens>(page)).story?.retry, { timeout: 10_000 }).toBe(1);
  s = await state<Screens>(page);
  expect(s.story).toEqual({ ready: false, loading: true, retry: 1 });
  expect(marks(s)).toBe(1);
  expect(await page.evaluate(() => (window as Window & Slow).__artReads)).toEqual([PICTURES]);

  // The read comes in the second round: the story opens with its pictures, and the mark is gone.
  await page.evaluate(() => (window as Window & Slow).__artRelease!());
  s = await arrive<Screens>(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: ID, loading: false, retry: 1 });
  expect(s.story!.stage).toMatchObject({ backdrop: 'bg_office_day', cg: 'cg_test_wait' });
  for (const key of PICTURES) expect(await textureSize(page, key), key).toEqual({ w: 4, h: 6 });
  expect(marks(s)).toBe(0);
  expect(await page.evaluate(() => (window as Window & Slow).__artReads)).toEqual([PICTURES]);
  expect(errors).toEqual([]);
});

test('@story a read slower than both waits starts the story with what stands in for its pictures', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
  const errors = await lobby(page, 'artWait=900');
  // A device slower than both waits: the read is let go only once the story is up without it.
  await page.evaluate(() => {
    const w = window as Window & Slow;
    w.__artReads = [];
    const held = new Promise<void>(done => { w.__artRelease = done; });
    window.__funchArtDelay = keys => { w.__artReads!.push([...keys]); return held; };
  });
  await startStory(page);

  const s = await arrive<Screens>(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: ID, loading: false, retry: 1, line: 0 });
  // A story's CG without its picture is left out, and the place is drawn (or a bundled street stands in).
  expect(s.story!.stage.cg).toBeNull();
  expect(s.story!.stage.backdrop).not.toBe('bg_office_day');
  expect(marks(s)).toBe(0);
  expect(warnings.filter(w => w.includes('did not come'))).toHaveLength(1);
  expect(warnings.find(w => w.includes('did not come'))).toContain(PICTURES.join(', '));

  // What the late read would bring is not loaded behind the story's back.
  await page.evaluate(() => (window as Window & Slow).__artRelease!());
  await page.waitForTimeout(500);
  for (const key of PICTURES) expect(await textureSize(page, key), key).toEqual({ w: 0, h: 0 });
  expect(await page.evaluate(() => (window as Window & Slow).__artReads)).toEqual([PICTURES]);
  expect((await state<Screens>(page)).story!.stage.cg).toBeNull();
  expect(errors).toEqual([]);
});

test('@story a picture that cannot be read at first is read once more and shows', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
  // The CG's file is not whole yet when the story opens (its bytes do not match the pack's list).
  const errors = await lobby(page, '', installed(['cg_test_wait']));
  // Where seedPack() put that file (src/core/update.ts, the layout of an installed pack).
  const packId = (JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as { meta: { contentPackId: string } }).meta.contentPackId;
  const path = `packs/${packId}/${pack.version}/art/${createHash('sha256').update(TINY).digest('hex').slice(0, 12)}/cg_test_wait.png`;
  // By the second read (the retry) the device has the picture whole.
  await page.evaluate(({ at, bytes }) => {
    const w = window as Window & Slow;
    w.__artReads = [];
    window.__funchArtDelay = keys => {
      w.__artReads!.push([...keys]);
      if (w.__artReads!.length < 2) return Promise.resolve();
      return new Promise<void>((done, fail) => {
        const req = indexedDB.open('funch-files', 1);
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const db = req.result, tx = db.transaction('files', 'readwrite');
          tx.objectStore('files').put(new Uint8Array(bytes), at);
          tx.oncomplete = () => { db.close(); done(); };
          tx.onerror = () => fail(tx.error);
        };
      });
    };
  }, { at: path, bytes: [...TINY] });
  await startStory(page);

  const s = await arrive<Screens>(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: ID, loading: false, retry: 1 });
  expect(s.story!.stage).toMatchObject({ backdrop: 'bg_office_day', cg: 'cg_test_wait' });
  for (const key of PICTURES) expect(await textureSize(page, key), key).toEqual({ w: 4, h: 6 });
  // Only what failed was read again, once.
  expect(await page.evaluate(() => (window as Window & Slow).__artReads)).toEqual([PICTURES, ['cg_test_wait']]);
  expect(warnings.filter(w => w.includes('did not match') && w.includes('cg_test_wait'))).toHaveLength(1);
  expect(warnings.filter(w => w.includes('did not come'))).toEqual([]);
  expect(errors).toEqual([]);
});
