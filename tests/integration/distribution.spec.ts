// Playwright: pictures a content pack brings from the distribution server (src/core/distribution.ts,
// docs/handoff/06-distribution.md). An installed pack's picture becomes the texture of its key at
// boot, in place of a bundled one with the same key; one whose bytes no longer match the pack's
// manifest is left out with a warning, and the game boots as usual. The pack is seeded into the
// web file store as if the update had downloaded it (game.ts seedPack); nothing of it is in data/.
import { expect, test, type Page } from '@playwright/test';
import { arrive, open, seedPack } from './game';
import type { Screens } from './screens';

/** A 4×6 solid PNG: no bundled picture has that size, so a texture of it came from the pack. */
const TINY = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAGCAIAAABrW6giAAAAFElEQVR4nGM8EaDBAANMDEiAHA4AYcIBTILgGfkAAAAASUVORK5CYII=', 'base64');

/** A pack with nothing in it but its pictures (what a picture-only release brings). Dummy. */
const pack = {
  id: 'adult', version: '1.0.1',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [], scripts: {},
};

/** The size of texture `key` (0×0 when there is none). */
const textureSize = (page: Page, key: string): Promise<{ w: number; h: number }> => page.evaluate(k => {
  const g = window.__phaserGame;
  if (!g || !g.textures.exists(k)) return { w: 0, h: 0 };
  const src = g.textures.get(k).getSourceImage() as { width: number; height: number };
  return { w: src.width, h: src.height };
}, key);

test('@dist an installed pack\'s pictures become textures by key and the title stands its key art', async ({ page }) => {
  await seedPack(page, pack, { 'title_key.png': { data: TINY }, 'cg_test_01.png': { data: TINY } });
  const errors = await open(page, 'seed=1');
  const s = await arrive<Screens>(page, 'Title');
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(await textureSize(page, 'cg_test_01')).toEqual({ w: 4, h: 6 });
  expect(s.title!.art).toBe('title_key');
  expect(errors).toEqual([]);
});

test('@dist a picture whose bytes do not match the manifest is left out with a warning; the game still boots', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
  await seedPack(page, pack, { 'cg_test_02.png': { data: Buffer.from('not the picture'), listed: TINY } });
  const errors = await open(page, 'seed=1');
  await arrive<Screens>(page, 'Title');
  expect(await textureSize(page, 'cg_test_02')).toEqual({ w: 0, h: 0 });
  expect(warnings.some(w => w.includes('did not match') && w.includes('cg_test_02'))).toBe(true);
  expect(errors).toEqual([]);
});
